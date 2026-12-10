using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;
using System.Windows.Forms;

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
                Process.Start(new ProcessStartInfo(executable) { WorkingDirectory = installed, UseShellExecute = false });
            }
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Metro Game 无法启动", MessageBoxButtons.OK, MessageBoxIcon.Error);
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
