using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using TerraBake;

// Bytes into bytes with terrabake_glb.dll alone:
//   GlbSmoke <city file> <its terrain file> <terrain file of another area> <GLB to write>
class GlbSmoke
{
    // The C# lines of README.md, in their order; the lines around them are the test's own.
    static async Task<int> Documented(string cityPath, string terrainPath, string outPath, CancellationToken token)
    {
        // Inside an async method, with a CancellationToken named token
        byte[] city = File.ReadAllBytes(cityPath), terrain = File.ReadAllBytes(terrainPath);
        MapGlb map = await GlbExporter.ExportAsync(city, terrain, new GlbOptions(), token);
        File.WriteAllBytes(outPath, map.Bytes);
        foreach (GlbNotice notice in map.Notices)
            File.WriteAllText(outPath + "." + notice.Name, notice.Text);
        return map.Notices.Length;
    }

    static void Check(bool holds, string what)
    {
        if (!holds) throw new Exception(what);
    }

    // The text of the export's refusal.
    static async Task<string> Refused(byte[] city, byte[] terrain)
    {
        try { await GlbExporter.ExportAsync(city, terrain); }
        catch (InvalidDataException e) { return e.Message; }
        throw new Exception("An input without a result was accepted");
    }

    // In a domain of its own: an export nobody waits for.
    static void StartAndLeave()
    {
        var paths = (string[])AppDomain.CurrentDomain.GetData("paths");
        GC.KeepAlive(GlbExporter.ExportAsync(File.ReadAllBytes(paths[0]), File.ReadAllBytes(paths[1])));
    }

    static async Task Run(string[] args)
    {
        byte[] city = File.ReadAllBytes(args[0]), terrain = File.ReadAllBytes(args[1]);
        var clock = Stopwatch.StartNew();
        Check(await Documented(args[0], args[1], args[3], CancellationToken.None) == 2, "Two notices");
        double whole = clock.Elapsed.TotalSeconds;
        byte[] written = File.ReadAllBytes(args[3]);
        Check(Encoding.ASCII.GetString(written, 0, 4) == "glTF" && BitConverter.ToUInt32(written, 4) == 2 &&
            BitConverter.ToUInt32(written, 8) == written.Length, "The head of a GLB");
        Console.WriteLine("GLB of " + written.Length + " bytes, " + whole.ToString("F2") + " s");

        // The caller's arrays are free as soon as the task is there.
        byte[] mine = (byte[])city.Clone();
        var pending = GlbExporter.ExportAsync(mine, terrain, new GlbOptions { Threads = 1 });
        Array.Clear(mine, 0, mine.Length);
        var again = await pending;
        Check(again.Bytes.SequenceEqual(written), "The same bytes with one thread");
        Check(again.Report.StartsWith("{") && again.Notices.All(n => n.Text.Length > 0), "Report and notices");
        var flat = await GlbExporter.ExportAsync(city, null);
        Check(flat.Notices.Length == 1 && !flat.Bytes.SequenceEqual(written), "The flat map");
        var small = await GlbExporter.ExportAsync(city, terrain, new GlbOptions { Small = true });
        Check(small.Bytes.Length < written.Length, "The small form");
        Console.WriteLine("Same bytes with one thread, flat " + flat.Bytes.Length + " bytes, small " +
            small.Bytes.Length + " bytes");

        var editable = await GlbExporter.ExportAsync(city, terrain, new GlbOptions { Editable = true, ShapesOnly = true });
        Check(editable.Report.Contains("\"from_features\""), "Editable objects in the report");
        foreach (var style in new[] { GlbStyle.Natural, GlbStyle.Model })
        {
            var look = await GlbExporter.ExportAsync(city, terrain, new GlbOptions { Style = style, ShapesOnly = true });
            var name = "\"style\":\"" + style.ToString().ToLowerInvariant() + "\"";
            Check(look.Report.Contains(name), "The look in the report");
        }

        string other = await Refused(city, File.ReadAllBytes(args[2]));
        Check(other.Contains("another area"), other);
        string cut = await Refused(city.Take(city.Length / 2).ToArray(), terrain);
        Check(cut.Contains("city file"), cut);
        Console.WriteLine("Refused: " + other);
        Console.WriteLine("Refused: " + cut);

        // Cancelled a tenth of the way: no result, and it ends soon.
        using (var stop = new CancellationTokenSource())
        {
            var running = GlbExporter.ExportAsync(city, terrain, new GlbOptions(), stop.Token);
            Thread.Sleep((int)(whole * 100));
            Check(!running.IsCompleted, "Ended before it could be cancelled");
            clock.Restart();
            stop.Cancel();
            try { await running; throw new Exception("A result after the cancel"); }
            catch (OperationCanceledException) { }
            Console.WriteLine("Cancelled after " + (whole / 10).ToString("F2") + " s, ended " +
                clock.Elapsed.TotalSeconds.ToString("F2") + " s later");
        }

        // A game reloads its scripts while an export runs: the domain can be unloaded, and the next
        // one exports as before.
        AppDomain reloaded = AppDomain.CreateDomain("reloaded");
        reloaded.SetData("paths", args);
        reloaded.DoCallBack(StartAndLeave);
        clock.Restart();
        AppDomain.Unload(reloaded);
        Console.WriteLine("Domain unloaded in " + clock.Elapsed.TotalSeconds.ToString("F2") + " s with an export running");
        Check((await GlbExporter.ExportAsync(city, null)).Bytes.SequenceEqual(flat.Bytes), "An export after the reload");

        var ours = Process.GetCurrentProcess().Modules.Cast<ProcessModule>().Select(m => m.ModuleName.ToLowerInvariant())
            .Where(n => n.Contains("terrabake") || n.Contains("duckdb")).ToArray();
        Check(ours.Length == 1 && ours[0] == "terrabake_glb.dll", "Loaded: " + string.Join(", ", ours));
        Console.WriteLine("Loaded of the project: terrabake_glb.dll alone");
    }

    static void Main(string[] args) { Run(args).GetAwaiter().GetResult(); }
}
