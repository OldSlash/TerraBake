using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using WorldMaps;

// The C# lines of docs/native.md ("Unity and the C ABI"), compiled with the smoke test.
public static class MapJobs
{
    public static async Task<byte[]> BakeAndRead(string root, CancellationToken stop)
    {
        var output = Path.Combine(root, "native");
        await CityBake.FetchAsync(stop, "kamikochi",
            "--areas-dir", Path.Combine(root, "areas"),
            "--bake-settings", Path.Combine(root, "bake.toml"),
            "--settings", Path.Combine(root, "fetch.toml"),
            "--data-dir", Path.Combine(root, "data"));
        await CityBake.BakeAsync(stop, "bake", "kamikochi",
            "--areas-dir", Path.Combine(root, "areas"),
            "--settings", Path.Combine(root, "bake.toml"),
            "--data-dir", Path.Combine(root, "data"),
            "--baked-dir", output, "--ids");
        return await CityBake.LoadAsync(
            Path.Combine(output, "kamikochi", "tiles", "0_0.city.parquet"), stop);
    }
}

internal static class ManagedSmoke
{
    static int Main(string[] args)
    {
        Check(args[0], args[1]).GetAwaiter().GetResult();
        Console.WriteLine("C# bake, publish, load, cancellation and error checks passed");
        return 0;
    }

    static async Task Check(string area, string output)
    {
        var token = CancellationToken.None;
        string report = await CityBake.BakeAsync(token, "bake", area, "--layers", "buildings",
            "--ids", "--baked-dir", output);
        if (!report.Contains("buildings")) throw new Exception("Report missing");
        var releases = Path.Combine(output, "releases");
        string manifest = await CityBake.PublishAsync(token, releases, "game-1", "--area", area, "--baked-dir", output);
        if (!manifest.Contains("game-1") || !File.Exists(Path.Combine(releases, "game-1", "manifest.json")))
            throw new Exception("Missing native snapshot");
        using (var cts = new CancellationTokenSource())
        {
            var job = CityBake.PublishAsync(cts.Token, releases, "cancelled", "--area", area, "--baked-dir", output);
            cts.Cancel();
            try { await job; throw new Exception("Publication ignored cancellation"); }
            catch (OperationCanceledException) { }
            // Neither the snapshot nor its `.cancelled.partial` or `.cancelled.lock` is left.
            if (Directory.Exists(Path.Combine(releases, "cancelled")) ||
                Directory.GetFileSystemEntries(releases).Any(p => Path.GetFileName(p).StartsWith(".")))
                throw new Exception("Cancelled publication left a partial snapshot");
        }
        var tile = Directory.GetFiles(Path.Combine(output, area, "tiles"), "*.city.parquet").First();
        byte[] data = await CityBake.LoadAsync(tile);
        if (!File.ReadAllBytes(tile).SequenceEqual(data)) throw new Exception("Wrong tile");
        try
        {
            await CityBake.LoadAsync(tile + ".missing");
            throw new Exception("Missing file accepted");
        }
        catch (InvalidOperationException) { }
        using (var cts = new CancellationTokenSource())
        {
            var job = CityBake.BakeAsync(cts.Token, "bake", area, "--baked-dir", output);
            cts.Cancel();
            try { await job; throw new Exception("Ignored cancellation"); }
            catch (OperationCanceledException) { }
        }
        if (!data.SequenceEqual(File.ReadAllBytes(tile))) throw new Exception("Changed output");
    }
}
