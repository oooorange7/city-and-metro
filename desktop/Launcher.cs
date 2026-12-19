using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Launcher
{
    [STAThread]
    private static void Main()
    {
        try
        {
            var basePath = Environment.GetEnvironmentVariable("METRO_GAME_APP_DIR");
            if (String.IsNullOrWhiteSpace(basePath))
                basePath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MetroGame");

            using (var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("MetroGamePayload.zip"))
            using (var sha = SHA256.Create())
            {
                if (payload == null) throw new InvalidOperationException("安装资源不完整。");
                var version = BitConverter.ToString(sha.ComputeHash(payload)).Replace("-", "").Substring(0, 20).ToLowerInvariant();
                var versions = Path.GetFullPath(Path.Combine(basePath, "versions"));
                Directory.CreateDirectory(versions);
                var installed = Path.Combine(versions, version);
                var executable = Path.Combine(installed, "Metro Game.exe");
                using (var mutex = new Mutex(false, @"Local\MetroGameInstall-" + version))
                {
                    try
                    {
                        try { mutex.WaitOne(); } catch (AbandonedMutexException) { }
                        if (!File.Exists(executable))
                        {
                            payload.Position = 0;
                            Install(payload, versions, installed);
                        }
                    }
                    finally { mutex.ReleaseMutex(); }
                }
                EnsureHighPerformanceGpu(executable);
                CleanupOldVersions(versions, version);
                Process.Start(new ProcessStartInfo(executable) { WorkingDirectory = installed, UseShellExecute = false });
            }
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Metro Game 无法启动", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static void CleanupOldVersions(string versionsDir, string currentVersion)
    {
        try
        {
            var dirs = Directory.GetDirectories(versionsDir);
            for (var i = 0; i < dirs.Length; i++)
            {
                var dir = dirs[i];
                var name = Path.GetFileName(dir);
                if (String.Equals(name, currentVersion, StringComparison.OrdinalIgnoreCase)) continue;
                try { Directory.Delete(dir, true); } catch { }
            }
            var zips = Directory.GetFiles(versionsDir, "*.zip");
            for (var i = 0; i < zips.Length; i++)
            {
                try { File.Delete(zips[i]); } catch { }
            }
            using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\DirectX\UserGpuPreferences", true))
            {
                if (key == null) return;
                var prefix = versionsDir.TrimEnd('\\') + @"\";
                var names = key.GetValueNames();
                for (var i = 0; i < names.Length; i++)
                {
                    var valName = names[i];
                    if (valName.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) && !File.Exists(valName))
                    {
                        try { key.DeleteValue(valName, false); } catch { }
                    }
                }
            }
        }
        catch
        {
            // Ignore cleanup failures so launch always proceeds.
        }
    }

    private static void EnsureHighPerformanceGpu(string executable)
    {
        try
        {
            using (var key = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\DirectX\UserGpuPreferences"))
            {
                if (key == null) return;
                var current = key.GetValue(executable) as string;
                if (String.IsNullOrEmpty(current))
                    key.SetValue(executable, "GpuPreference=2;", RegistryValueKind.String);
            }
        }
        catch
        {
            // Ignore registry failures so launch always proceeds.
        }
    }

    private static void Install(Stream payload, string versions, string installed)
    {
        var id = Guid.NewGuid().ToString("N");
        var archive = Path.Combine(versions, id + ".zip");
        var staging = Path.GetFullPath(Path.Combine(versions, id + ".installing"));
        if (!String.Equals(Path.GetDirectoryName(staging), versions, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("安装目录无效。");
        try
        {
            using (var output = new FileStream(archive, FileMode.CreateNew, FileAccess.Write))
                payload.CopyTo(output);
            ZipFile.ExtractToDirectory(archive, staging);
            if (!File.Exists(Path.Combine(staging, "Metro Game.exe")))
                throw new InvalidOperationException("安装资源缺少游戏程序。");
            if (Directory.Exists(installed))
                Directory.Move(installed, installed + ".old-" + id);
            Directory.Move(staging, installed);
        }
        finally
        {
            if (File.Exists(archive)) File.Delete(archive);
            if (Directory.Exists(staging)) Directory.Delete(staging, true);
        }
    }
}
