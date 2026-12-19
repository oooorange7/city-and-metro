package com.oooorange.metrogame;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

public class SaveStoreTest {

    @Rule
    public TemporaryFolder tmp = new TemporaryFolder();

    private static String makeEnvelope(String body) {
        Map<String, Object> env = new LinkedHashMap<>();
        env.put("format", "city-metro-save");
        env.put("version", 2);
        env.put("gameVersion", "2.7.0");
        env.put("savedAt", 1700000000000L);
        env.put("checksum", SaveStore.fnv1aHex(body));
        env.put("body", body);
        return MiniJson.stringify(env);
    }

    private static Map<String, Object> makeIndex(String gameId, String slotId, String key, String kind, int day) {
        Map<String, Object> game = new LinkedHashMap<>();
        game.put("gameId", gameId);
        game.put("name", "广州自营");
        game.put("mode", "challenge");
        game.put("map", "gz");

        Map<String, Object> slot = new LinkedHashMap<>();
        slot.put("slotId", slotId);
        slot.put("key", key);
        slot.put("gameId", gameId);
        slot.put("kind", kind);
        slot.put("name", "广州自营");
        slot.put("date", Arrays.asList(1995, 3, day));
        slot.put("store", "desktop");

        Map<String, Object> games = new LinkedHashMap<>();
        games.put("g1", game);
        Map<String, Object> slots = new LinkedHashMap<>();
        slots.put(slotId, slot);

        Map<String, Object> idx = new LinkedHashMap<>();
        idx.put("games", games);
        idx.put("slots", slots);
        return idx;
    }

    @Test
    public void fnv1aMatchesJavaScriptImplementation() {
        // Known FNV-1a 32-bit hash for ASCII and CJK UTF-16 code units.
        assertEquals("811c9dc5", SaveStore.fnv1aHex(""));
        assertEquals("e40c292c", SaveStore.fnv1aHex("a"));
        String body = "{\"name\":\"广州地铁\"}";
        String env = makeEnvelope(body);
        Map<String, Object> parsed = SaveStore.validateEnvelope(env);
        assertEquals(body, parsed.get("body"));
    }

    @Test
    public void putWriteIndexGetAndFallbackFromBackup() throws Exception {
        File root = tmp.newFolder("saves");
        SaveStore store = new SaveStore(root);
        assertEquals("{\"games\":{},\"slots\":{}}", store.readIndex());

        String key = "metro-game.community.slot.g1.m1";
        String envelope = makeEnvelope("{\"clock\":{\"y\":1995,\"m\":3,\"d\":1}}");
        store.put(key, envelope);
        store.writeIndex(MiniJson.stringify(makeIndex("g1", "g1.m1", key, "manual", 1)));

        assertEquals(envelope, store.get(key));

        // Corrupt active save file and verify automatic fallback to archive backup.
        File active = new File(new File(root, "Saves"), key + ".cmsave.json");
        try (FileOutputStream fos = new FileOutputStream(active)) {
            fos.write("corrupted-json".getBytes(StandardCharsets.UTF_8));
        }
        assertEquals(envelope, store.get(key));

        // Corrupt index.json and verify recovery from index.previous.json on reopen.
        String key2 = "metro-game.community.slot.g1.m2";
        String envelope2 = makeEnvelope("{\"clock\":{\"y\":1995,\"m\":3,\"d\":2}}");
        store.put(key2, envelope2);
        store.writeIndex(MiniJson.stringify(makeIndex("g1", "g1.m2", key2, "manual", 2)));

        File indexFile = new File(root, "index.json");
        try (FileOutputStream fos = new FileOutputStream(indexFile)) {
            fos.write("{broken".getBytes(StandardCharsets.UTF_8));
        }

        SaveStore recovered = new SaveStore(root);
        assertFalse(recovered.getRecoveryMessage().isEmpty());
        Map<String, Object> idx = MiniJson.parseObject(recovered.readIndex());
        assertNotNull(((Map<?, ?>) idx.get("slots")).get("g1.m1"));
    }

    @Test
    public void exportZipContainsSavesAndBackups() throws Exception {
        File root = tmp.newFolder("saves-zip");
        SaveStore store = new SaveStore(root);
        String key = "metro-game.community.slot.g1.a1";
        String envelope = makeEnvelope("{\"ok\":true}");
        store.put(key, envelope);
        store.writeIndex(MiniJson.stringify(makeIndex("g1", "g1.a1", key, "auto", 5)));

        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        store.exportAllBackupsZip(bos);

        boolean hasIndex = false, hasSave = false, hasBackup = false;
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(bos.toByteArray()))) {
            ZipEntry e;
            while ((e = zis.getNextEntry()) != null) {
                if ("index.json".equals(e.getName())) hasIndex = true;
                if (e.getName().startsWith("Saves/") && e.getName().endsWith(".cmsave.json")) hasSave = true;
                if (e.getName().startsWith("Backups/") && e.getName().endsWith(".cmsave.json")) hasBackup = true;
            }
        }
        assertTrue(hasIndex);
        assertTrue(hasSave);
        assertTrue(hasBackup);

        Map<String, Object> summary = store.summary();
        assertEquals(1, summary.get("games"));
        assertEquals(1, summary.get("slots"));
        assertTrue(((Number) summary.get("backups")).longValue() >= 1);
    }

    @Test
    public void autoBackupsPrunedToTwelve() throws Exception {
        File root = tmp.newFolder("saves-prune");
        SaveStore store = new SaveStore(root);
        for (int i = 1; i <= 16; i++) {
            String key = "metro-game.community.slot.g1.a" + i;
            String env = makeEnvelope("{\"step\":" + i + "}");
            store.put(key, env);
            store.writeIndex(MiniJson.stringify(makeIndex("g1", "g1.a1", key, "auto", i)));
            // Slight mtime spacing for deterministic sort.
            File backups = new File(root, "Backups");
            File[] dirs = backups.listFiles();
            if (dirs != null && dirs.length > 0) {
                File[] files = dirs[0].listFiles();
                if (files != null) {
                    for (File f : files) {
                        if (f.getName().contains(".a" + i + ".")) {
                            //noinspection ResultOfMethodCallIgnored
                            f.setLastModified(1700000000000L + i * 1000L);
                        }
                    }
                }
            }
        }
        Map<String, Object> summary = store.summary();
        long backups = ((Number) summary.get("backups")).longValue();
        assertTrue("Expected <= 13 auto backups kept, got " + backups, backups <= 13);
    }
}
