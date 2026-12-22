using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using WorldMaps;

internal class ManagedWorkflow
{
    static int Main(string[] args)
    {
        Check(args[0]).GetAwaiter().GetResult();
        Console.WriteLine("Managed fetch, bake, join, dump, stats, load and world jobs passed");
        return 0;
    }

    static async Task Check(string source)
    {
        var token = CancellationToken.None;
        const string area = "managed";
        File.WriteAllText("areas/managed.toml", "name = \"Demo\"\nanchor = [139.75, 35.68]\nsize_m = [2000, 2000]\n");
        File.WriteAllText("catalog.json", "{\"latest\":\"2099-01-01.0\"}");
        string fetch = await CityBake.FetchAsync(token, area, "--source", source, "--catalog", "catalog.json");
        if (!fetch.Contains("infrastructure")) throw new Exception("Missing release");
        await CityBake.BakeAsync(token, "bake", area, "--ids");
        await CityBake.CommandAsync("join", token, area, "--ids");
        const string city = "data/baked/managed.city.parquet";
        if (!File.ReadAllBytes(city).SequenceEqual(await CityBake.LoadAsync(city)))
            throw new Exception("Different city bytes");
        string dump = await CityBake.CommandAsync("dump", token, city);
        string stats = await CityBake.CommandAsync("stats", token, city);
        if (!dump.StartsWith("citymap-dump 0") || !stats.Contains("bytes_per_building"))
            throw new Exception("Missing city report");
        File.WriteAllText("points.txt","139.75 35.68\n");
        await CityBake.WorldAsync(token, "plan", "client", "--tiles", "points.txt",
            "--source", source, "--catalog", "catalog.json");
        var result = await CityBake.WorldAsync(token, "run", "client");
        if (!result.Contains("\"baked\":1")) throw new Exception(result);
        using (var cts = new CancellationTokenSource())
        {
            var server = CityBake.CommandAsync("serve", cts.Token, "--port", "0");
            await Task.Delay(250);
            cts.Cancel();
            try { await server; throw new Exception("Server ignored cancellation"); }
            catch (OperationCanceledException) { }
        }
    }
}
