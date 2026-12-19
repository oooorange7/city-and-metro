package com.oooorange.metrogame;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Native Android file-backed save store with 100% parity to desktop/save-store.cjs:
 * atomic writes + fsync, FNV-1a envelope verification, per-game archive backups
 * (retaining last 12 auto backups + all manual backups), previous-index recovery,
 * and full backup ZIP export.
 */
public final class SaveStore {

    private static final Pattern KEY_PATTERN =
            Pattern.compile("^metro-game\\.community\\.slot\\.[a-zA-Z0-9_.-]{1,220}$");
    private static final int MAX_BYTES = 64 * 1024 * 1024;
    private static final Set<String> VALID_KINDS = new HashSet<>(Arrays.asList("manual", "auto", "backup"));

    private final File root;
    private final File activeDir;
    private final File backupsDir;
    private final File importsDir;
    private final File originalsDir;
    private final File indexPath;
    private final File previousPath;

    private Map<String, Object> index;
    private String recoveryMessage = "";

    public SaveStore(File rootDir) throws IOException {
        this.root = rootDir;
        this.activeDir = new File(root, "Saves");
        this.backupsDir = new File(root, "Backups");
        this.importsDir = new File(root, "待导入");
        this.originalsDir = new File(root, "已导入原件");
        this.indexPath = new File(root, "index.json");
        this.previousPath = new File(root, "index.previous.json");

        ensureDir(activeDir);
        ensureDir(backupsDir);
        ensureDir(importsDir);
        ensureDir(originalsDir);

        Map<String, Object> loaded = readCandidate(indexPath);
        if (loaded == null) {
            loaded = readCandidate(previousPath);
            if (loaded != null) {
                atomicWrite(indexPath, MiniJson.stringify(loaded));
                recoveryMessage = "已从上一份完好的目录恢复存档。";
            } else if (indexPath.exists() || previousPath.exists() || hasAnySaveFile(activeDir)) {
                throw new IOException("存档目录损坏，现有进度文件和历史备份仍保留在本机存档目录中。");
            } else {
                loaded = emptyIndex();
                atomicWrite(indexPath, MiniJson.stringify(loaded));
            }
        }
        this.index = loaded;
    }

    public File getRoot() {
        return root;
    }

    public String getRecoveryMessage() {
        return recoveryMessage;
    }

    public synchronized String readIndex() {
        return MiniJson.stringify(index);
    }

    public synchronized void writeIndex(String json) throws IOException {
        Map<String, Object> next = validateIndex(json);
        Map<String, Object> curSlots = asMap(index.get("slots"));
        Map<String, Object> nextSlots = asMap(next.get("slots"));

        Set<String> existingKeys = new HashSet<>();
        for (Object slotObj : curSlots.values()) {
            Map<String, Object> slot = asMap(slotObj);
            existingKeys.add(String.valueOf(slot.get("key")));
        }

        Set<String> autoGameIds = new HashSet<>();
        for (Object slotObj : nextSlots.values()) {
            Map<String, Object> slot = asMap(slotObj);
            String key = String.valueOf(slot.get("key"));
            if (existingKeys.contains(key)) continue;

            String value = readText(slotFile(key));
            validateEnvelope(value);
            atomicWrite(archiveOf(slot), value);
            String gameId = String.valueOf(slot.get("gameId"));
            String name = slot.get("name") != null ? String.valueOf(slot.get("name")) : gameId;
            atomicWrite(new File(archiveDir(gameId), "进度名称.txt"), name);
            if ("auto".equals(slot.get("kind"))) {
                autoGameIds.add(gameId);
            }
        }

        atomicWrite(previousPath, MiniJson.stringify(index));
        atomicWrite(indexPath, json);
        this.index = next;

        for (String gameId : autoGameIds) {
            try {
                pruneAutomatic(gameId);
            } catch (Exception ignored) {
                // Keep extra backups rather than failing save commit.
            }
        }
    }

    public synchronized void put(String key, String value) throws IOException {
        validateEnvelope(value);
        atomicWrite(slotFile(key), value);
    }

    public synchronized String get(String key) throws IOException {
        File file = slotFile(key);
        Map<String, Object> matchedSlot = findSlotByKey(key);
        String original = null;
        if (file.exists()) {
            original = readText(file);
            try {
                validateEnvelope(original);
                return original;
            } catch (Exception ignored) {
                // Fall through to archive backup.
            }
        }
        if (matchedSlot != null) {
            File archive = archiveOf(matchedSlot);
            if (archive.exists()) {
                return readText(archive);
            }
        }
        return original;
    }

    public synchronized void remove(String key) {
        if (findSlotByKey(key) != null) return;
        File f = slotFile(key);
        if (f.exists()) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    public synchronized List<Map<String, Object>> importFiles() {
        List<Map<String, Object>> results = new ArrayList<>();
        File[] files = importsDir.listFiles();
        if (files == null) return results;
        Arrays.sort(files, Comparator.comparing(File::getName));
        for (File f : files) {
            if (!f.isFile() || !f.getName().toLowerCase(Locale.ROOT).endsWith(".cmsave.json")) {
                continue;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("name", f.getName());
            if (f.length() > MAX_BYTES) {
                item.put("error", "文件过大");
                results.add(item);
                continue;
            }
            try {
                String value = readText(f);
                if (value.startsWith("\uFEFF")) value = value.substring(1);
                item.put("value", value);
                item.put("digest", sha256Hex(value));
            } catch (IOException e) {
                item.put("error", e.getMessage() != null ? e.getMessage() : "读取失败");
            }
            results.add(item);
        }
        return results;
    }

    public synchronized void finishImport(String name, String digest) throws IOException {
        if (name == null || !new File(name).getName().equals(name)
                || !name.toLowerCase(Locale.ROOT).endsWith(".cmsave.json")) {
            throw new IllegalArgumentException("文件名无效");
        }
        boolean saved = false;
        for (Object slotObj : asMap(index.get("slots")).values()) {
            Map<String, Object> slot = asMap(slotObj);
            if (digest != null && digest.equals(slot.get("importSource"))) {
                saved = true;
                break;
            }
        }
        if (!saved) throw new IllegalStateException("导入尚未保存");

        File source = new File(importsDir, name);
        if (!source.exists()) return;
        File dest = new File(originalsDir, name);
        if (!dest.exists()) {
            moveFile(source, dest);
        } else if (readText(source).equals(readText(dest))) {
            //noinspection ResultOfMethodCallIgnored
            source.delete();
        } else {
            String prefix = digest.length() >= 10 ? digest.substring(0, 10) : digest;
            moveFile(source, new File(originalsDir, prefix + "-" + name));
        }
    }

    public synchronized Map<String, Object> summary() {
        Map<String, Object> out = new LinkedHashMap<>();
        int games = asMap(index.get("games")).size();
        int slots = asMap(index.get("slots")).size();
        long[] stats = new long[2]; // [backupCount, totalBytes]
        collectStats(root, stats);
        out.put("games", games);
        out.put("slots", slots);
        out.put("backups", stats[0]);
        out.put("bytes", stats[1]);
        out.put("path", root.getAbsolutePath());
        return out;
    }

    public synchronized void exportAllBackupsZip(OutputStream out) throws IOException {
        try (ZipOutputStream zos = new ZipOutputStream(out)) {
            zipFileIfExists(zos, indexPath, "index.json");
            zipFileIfExists(zos, previousPath, "index.previous.json");
            zipDir(zos, activeDir, "Saves");
            zipDir(zos, backupsDir, "Backups");
            zos.finish();
        }
    }

    // ---------------- Validation & Checksum ----------------

    public static String fnv1aHex(String body) {
        int hash = 0x811c9dc5;
        for (int i = 0; i < body.length(); i++) {
            hash ^= body.charAt(i);
            hash *= 0x01000193;
        }
        return String.format(Locale.ROOT, "%08x", hash & 0xffffffffL);
    }

    public static Map<String, Object> validateEnvelope(String value) {
        if (value == null || value.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES) {
            throw new IllegalArgumentException("存档大小无效");
        }
        Map<String, Object> env = MiniJson.parseObject(value);
        if (!"city-metro-save".equals(env.get("format")) || !(env.get("body") instanceof String)) {
            throw new IllegalArgumentException("存档格式无效");
        }
        String body = (String) env.get("body");
        String checksum = env.get("checksum") instanceof String ? (String) env.get("checksum") : "";
        if (!fnv1aHex(body).equals(checksum)) {
            throw new IllegalArgumentException("存档校验失败");
        }
        return env;
    }

    public static Map<String, Object> validateIndex(String json) {
        Map<String, Object> idx = MiniJson.parseObject(json);
        if (!(idx.get("games") instanceof Map<?, ?>) || !(idx.get("slots") instanceof Map<?, ?>)) {
            throw new IllegalArgumentException("存档目录格式无效");
        }
        Map<String, Object> games = asMap(idx.get("games"));
        Map<String, Object> slots = asMap(idx.get("slots"));
        for (Map.Entry<String, Object> entry : slots.entrySet()) {
            String id = entry.getKey();
            if (!(entry.getValue() instanceof Map<?, ?>)) {
                throw new IllegalArgumentException("存档目录条目无效");
            }
            Map<String, Object> slot = asMap(entry.getValue());
            String slotId = slot.get("slotId") instanceof String ? (String) slot.get("slotId") : null;
            String key = slot.get("key") instanceof String ? (String) slot.get("key") : null;
            String gameId = slot.get("gameId") instanceof String ? (String) slot.get("gameId") : null;
            String kind = slot.get("kind") instanceof String ? (String) slot.get("kind") : null;
            String store = slot.get("store") instanceof String ? (String) slot.get("store") : null;
            Object dateObj = slot.get("date");

            if (!id.equals(slotId)
                    || key == null || !KEY_PATTERN.matcher(key).matches()
                    || gameId == null || !games.containsKey(gameId)
                    || kind == null || !VALID_KINDS.contains(kind)
                    || !"desktop".equals(store)
                    || !isValidDate(dateObj)) {
                throw new IllegalArgumentException("存档目录条目无效");
            }
        }
        return idx;
    }

    private static boolean isValidDate(Object dateObj) {
        if (!(dateObj instanceof List<?>)) return false;
        List<?> list = (List<?>) dateObj;
        if (list.size() != 3) return false;
        for (Object item : list) {
            if (!(item instanceof Number)) return false;
            if (item instanceof Double || item instanceof Float) {
                double d = ((Number) item).doubleValue();
                if (!Double.isFinite(d) || d != Math.rint(d)) return false;
            }
        }
        return true;
    }

    // ---------------- Internal Helpers ----------------

    private static Map<String, Object> emptyIndex() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("games", new LinkedHashMap<String, Object>());
        m.put("slots", new LinkedHashMap<String, Object>());
        return m;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(Object obj) {
        if (obj instanceof Map<?, ?>) return (Map<String, Object>) obj;
        return Collections.emptyMap();
    }

    private Map<String, Object> readCandidate(File file) {
        if (!file.exists()) return null;
        try {
            Map<String, Object> cand = validateIndex(readText(file));
            for (Object slotObj : asMap(cand.get("slots")).values()) {
                Map<String, Object> slot = asMap(slotObj);
                if (!hasSlot(slot)) return null;
            }
            return cand;
        } catch (Exception ignored) {
            return null;
        }
    }

    private boolean hasSlot(Map<String, Object> slot) {
        String key = String.valueOf(slot.get("key"));
        return slotFile(key).exists() || archiveOf(slot).exists();
    }

    private Map<String, Object> findSlotByKey(String key) {
        for (Object slotObj : asMap(index.get("slots")).values()) {
            Map<String, Object> slot = asMap(slotObj);
            if (key.equals(slot.get("key"))) return slot;
        }
        return null;
    }

    private File slotFile(String key) {
        if (key == null || !KEY_PATTERN.matcher(key).matches()) {
            throw new IllegalArgumentException("存档标识无效");
        }
        return new File(activeDir, key + ".cmsave.json");
    }

    private File archiveDir(String gameId) {
        return new File(backupsDir, sha256Hex(gameId).substring(0, 16));
    }

    private File archiveOf(Map<String, Object> slot) {
        String gameId = String.valueOf(slot.get("gameId"));
        String kind = String.valueOf(slot.get("kind"));
        String key = String.valueOf(slot.get("key"));
        List<?> date = (List<?>) slot.get("date");
        String datePart = ((Number) date.get(0)).longValue() + "-"
                + ((Number) date.get(1)).longValue() + "-"
                + ((Number) date.get(2)).longValue();
        return new File(archiveDir(gameId), kind + "-" + datePart + "-" + key + ".cmsave.json");
    }

    private void pruneAutomatic(String gameId) {
        File dir = archiveDir(gameId);
        File[] list = dir.listFiles();
        if (list == null) return;

        Set<String> keep = new HashSet<>();
        for (Object slotObj : asMap(index.get("slots")).values()) {
            keep.add(archiveOf(asMap(slotObj)).getAbsolutePath());
        }
        Map<String, Object> prev = readCandidate(previousPath);
        if (prev != null) {
            for (Object slotObj : asMap(prev.get("slots")).values()) {
                keep.add(archiveOf(asMap(slotObj)).getAbsolutePath());
            }
        }

        List<File> autos = new ArrayList<>();
        for (File f : list) {
            if (f.isFile() && f.getName().startsWith("auto-") && f.getName().endsWith(".cmsave.json")) {
                autos.add(f);
            }
        }
        autos.sort((a, b) -> Long.compare(b.lastModified(), a.lastModified()));
        for (int i = 12; i < autos.size(); i++) {
            File f = autos.get(i);
            if (!keep.contains(f.getAbsolutePath())) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
    }

    private static boolean hasAnySaveFile(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return false;
        for (File f : files) {
            if (f.isFile() && f.getName().endsWith(".cmsave.json")) return true;
        }
        return false;
    }

    private static void ensureDir(File dir) throws IOException {
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("无法创建目录: " + dir.getAbsolutePath());
        }
    }

    private static void atomicWrite(File target, String content) throws IOException {
        File parent = target.getParentFile();
        if (parent != null) ensureDir(parent);
        File temp = new File(parent, "." + UUID.randomUUID() + ".tmp");
        try {
            byte[] data = content.getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream fos = new FileOutputStream(temp)) {
                fos.write(data);
                fos.flush();
                fos.getFD().sync();
            }
            moveFile(temp, target);
        } finally {
            if (temp.exists()) {
                //noinspection ResultOfMethodCallIgnored
                temp.delete();
            }
        }
    }

    private static void moveFile(File src, File dst) throws IOException {
        if (src.renameTo(dst)) return;
        // On Windows or cross-volume fallback, delete target first then rename.
        if (dst.exists() && !dst.delete()) {
            throw new IOException("无法替换文件: " + dst.getAbsolutePath());
        }
        if (!src.renameTo(dst)) {
            throw new IOException("无法写入文件: " + dst.getAbsolutePath());
        }
    }

    private static String readText(File file) throws IOException {
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream bos = new ByteArrayOutputStream((int) Math.min(file.length(), 1024 * 1024))) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) >= 0) {
                bos.write(buf, 0, n);
            }
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static String sha256Hex(String text) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.ROOT, "%02x", b & 0xff));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException(e);
        }
    }

    private void collectStats(File dir, long[] stats) {
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (f.isDirectory()) {
                collectStats(f, stats);
            } else if (f.isFile()) {
                stats[1] += f.length();
                if (f.getName().endsWith(".cmsave.json")
                        && f.getAbsolutePath().startsWith(backupsDir.getAbsolutePath())) {
                    stats[0]++;
                }
            }
        }
    }

    private static void zipFileIfExists(ZipOutputStream zos, File file, String entryName) throws IOException {
        if (!file.exists() || !file.isFile()) return;
        zos.putNextEntry(new ZipEntry(entryName));
        try (FileInputStream fis = new FileInputStream(file)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = fis.read(buf)) >= 0) {
                zos.write(buf, 0, n);
            }
        }
        zos.closeEntry();
    }

    private static void zipDir(ZipOutputStream zos, File dir, String prefix) throws IOException {
        File[] files = dir.listFiles();
        if (files == null) return;
        Arrays.sort(files, Comparator.comparing(File::getName));
        for (File f : files) {
            String path = prefix + "/" + f.getName();
            if (f.isDirectory()) {
                zipDir(zos, f, path);
            } else if (f.isFile()) {
                zipFileIfExists(zos, f, path);
            }
        }
    }
}
