using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using WorldMaps;

internal static class ManagedSmoke
{
    static int Main(string[] args)
    {
        Check(args[0], args[1]).GetAwaiter().GetResult();
        Console.WriteLine("C# bake, load, cancellation and error checks passed");
        return 0;
    }

    static async Task Check(string area, string output)
    {
        var token = CancellationToken.None;
        string report = await CityBake.BakeAsync(token, "bake", area, "--layers", "buildings",
            "--ids", "--baked-dir", output);
        if (!report.Contains("buildings")) throw new Exception("Report missing");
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
