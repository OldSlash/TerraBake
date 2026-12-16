using System;
using System.Linq;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using WorldMaps;

class GameReaderSmoke
{
    static void Main(string[] args) { Check(args[0],args.Length>1?args[1]:null).GetAwaiter().GetResult();
        if(args.Length>2){
            using (var pinned = MapReader.Pin(args[2], "trial1")) {
                var point = pinned.ReadAsync(null,0,0,MapLayers.None,MapFields.Places).GetAwaiter().GetResult();
                if(point.Places.Length!=2) throw new Exception("Pin");
            }
            CheckPinnedCopy(args[2]);
            Console.WriteLine("Pinned snapshot OK");
        } }

    static void Reject(Action read)
    {
        try { read(); }
        catch (InvalidDataException) { return; }
        throw new Exception("Accepted mismatched snapshot");
    }

    static void CheckPinnedCopy(string root)
    {
        string source = Path.Combine(root, "trial1");
        string scratch = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"));
        string dir = Path.Combine(scratch, "trial1");
        string manifest = Path.Combine(dir, "manifest.json");
        string file = Path.Combine(dir, "tiles", "0_0.city.parquet");
        Directory.CreateDirectory(Path.GetDirectoryName(file));
        try {
            string original = File.ReadAllText(Path.Combine(source, "manifest.json"));
            File.WriteAllText(manifest, original);
            File.Copy(Path.Combine(source, "tiles", "-1_0.city.parquet"), file);
            var pinned = MapReader.Pin(scratch, "trial1");
            foreach (var layers in new[] { MapLayers.None, MapLayers.Segments, MapLayers.All })
                Reject(() => pinned.ReadAsync(null, 0, 0, layers).GetAwaiter().GetResult());
            using (var trusted = MapReader.Pin(scratch, "trial1", verifyTiles: false)) {
                trusted.ReadAsync(null, 0, 0, MapLayers.All).GetAwaiter().GetResult();
                var damaged = File.ReadAllBytes(file);
                damaged[8] ^= 1;
                File.WriteAllBytes(file, damaged);
                try {
                    pinned.ReadAsync(null, 0, 0, MapLayers.All).GetAwaiter().GetResult();
                    throw new Exception("Missing identity check");
                } catch (InvalidDataException e) {
                    if (!e.Message.Contains("address or dimensions")) throw;
                }
                try {
                    trusted.ReadAsync(null, 0, 0, MapLayers.All).GetAwaiter().GetResult();
                    throw new Exception("Missing checksum check");
                } catch (InvalidDataException e) {
                    if (!e.Message.Contains("checksum")) throw;
                }
            }
            File.Copy(Path.Combine(source, "tiles", "0_0.city.parquet"), file, true);
            string other = original.Replace("2099-01-01.0", "2099-01-02.0");
            if (other == original) throw new Exception("Missing test release");
            File.WriteAllText(manifest, other);
            using (var changed = MapReader.Pin(scratch, "trial1"))
                Reject(() => changed.ReadAsync(null, 0, 0, MapLayers.None).GetAwaiter().GetResult());
            Reject(() => pinned.ReadAsync(0, 0, 0, MapLayers.None).GetAwaiter().GetResult());
            var pending = pinned.ReadAsync(null, 0, 0, MapLayers.Segments);
            var otherRead = pinned.ReadAsync(null, 0, 0, MapLayers.All);
            pinned.Dispose();
            pinned.Dispose();
            var roads = pending.GetAwaiter().GetResult();
            otherRead.GetAwaiter().GetResult();
            try {
                pinned.ReadAsync(null, 0, 0, MapLayers.None).GetAwaiter().GetResult();
                throw new Exception("Accepted closed snapshot");
            } catch (ObjectDisposedException) { }
            if (roads.Features.Length == 0 || roads.Features.Any(f => f.Layer != 2))
                throw new Exception("Expected roads from original pin");
        } finally { Directory.Delete(scratch, true); }
    }
    static async Task Check(string root,string extras)
    {
        string path = Path.Combine(root,"mixed.city.parquet");
        MapTile tile = await MapReader.ReadAsync(path, MapLayers.Segments);
        byte[] bytes = File.ReadAllBytes(path);
        if (!MapReader.VerifyCity(bytes)) throw new Exception("Valid city CRC");
        var corrupt = (byte[])bytes.Clone();
        corrupt[8] ^= 1;
        if (MapReader.VerifyCity(corrupt)) throw new Exception("Corrupt city CRC");
        var pending = MapReader.ReadAsync(bytes, MapLayers.Segments);
        Array.Clear(bytes, 0, bytes.Length);
        var mem = await pending;
        if (tile.UnitMetres != 0.1 || tile.LatitudeOrigin != 50 || tile.XY[0] != -20000 ||
            tile.XY[1] != -27000 || !mem.XY.SequenceEqual(tile.XY) || tile.Features.Length != 4 ||
            tile.Spans[3] != 2 || tile.VerifiedGroups.Single() != 1)
            throw new Exception("Segment mismatch");
        var graph = await MapReader.ReadAsync(Path.Combine(root,"graph.city.parquet"), MapLayers.All);
        if (graph.Nodes[graph.Features[2].FirstNode*2+1] != 3 ||
            graph.Features[2].LineKey != 987654321098765432UL) throw new Exception("Graph mismatch");
        var empty = await MapReader.ReadAsync(Path.Combine(root,"empty.city.parquet"), MapLayers.All);
        if (empty.Features.Length != 0) throw new Exception("Empty tile");
        var courtyard = await MapReader.ReadAsync("testdata/golden/full.city.parquet",MapLayers.Buildings);
        if (!courtyard.Parts.Where((v,i)=>i%2==0).Contains(1)) throw new Exception("Missing hole");
        try { await MapReader.ReadAsync(Path.Combine(root,"damaged.city.parquet"),MapLayers.All); throw new Exception("Corruption"); }
        catch (InvalidDataException) {}
        var cancelled = MapReader.ReadAsync(path, MapLayers.All, new CancellationToken(true));
        if (!cancelled.IsCanceled) throw new Exception("Pre-cancelled read");
        for (int round = 0; round < 16; ++round)
        {
            var first = MapReader.ReadAsync(path, MapLayers.Segments);
            var second = MapReader.ReadAsync(File.ReadAllBytes(path), MapLayers.Buildings);
            var bad = MapReader.ReadAsync(new byte[] { 1, 2 }, MapLayers.All);
            using (var cts = new CancellationTokenSource())
            {
                var racing = MapReader.ReadAsync(path, MapLayers.Segments, cts.Token);
                cts.Cancel();
                if (round % 4 == 0) GC.Collect();
                try
                {
                    // Completion can win a cancellation race on a tiny tile.
                    if (!(await racing).XY.SequenceEqual(tile.XY)) throw new Exception("Partial tile");
                }
                catch (OperationCanceledException) { if (!racing.IsCanceled) throw; }
            }
            try { await bad; throw new Exception("Invalid memory accepted"); }
            catch (InvalidDataException) {}
            if (!(await first).XY.SequenceEqual(tile.XY) || (await second).Features.Length == 0)
                throw new Exception("Overlapping reads");
        }
        Console.WriteLine("Concurrent reads, callback lifetime and cancellation races OK");
        if (extras != null)
        {
            string city = extras + ".city.parquet", data = extras + ".extras.parquet";
            var all = await MapReader.ReadAsync(city, MapLayers.None, data, MapFields.All);
            const MapFields original = MapFields.StreetNames | MapFields.Places | MapFields.RoofShape |
                MapFields.FacadeMaterial | MapFields.Floors;
            if (all.Features.Length != 0 || all.Available != original || all.Places.Length != 2 ||
                all.Places[0].X != 0 || all.Places[0].Sources[0].RecordId != "p1" ||
                all.StreetNames.First(s=>s!=null) != "\u901a\u308a / \u0421\u0430\u0434\u043e\u0432\u0430\u044f" ||
                all.RoofShape[0] != "gable" || all.Floors[0] != 3 || all.Floors[1] != null ||
                all.FacadeMaterial.Any(x => x != null)) throw new Exception("Extras mismatch");
            foreach (var field in new[]{MapFields.Places,MapFields.StreetNames,MapFields.Floors,
                                         MapFields.RoofShape,MapFields.FacadeMaterial})
            {
                var one = await MapReader.ReadAsync(File.ReadAllBytes(city),MapLayers.None,File.ReadAllBytes(data),field);
                if (one.Loaded != field || one.Available != original) throw new Exception("Mask");
            }
            Console.WriteLine("Typed Places, names and nullable building fields OK");
        }
        Console.WriteLine("Typed reads, geometry, graph, empty tile, cancellation and integrity OK");
    }
}
