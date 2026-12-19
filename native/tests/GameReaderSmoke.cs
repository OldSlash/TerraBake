using System;
using System.Linq;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using WorldMaps;

class GameReaderSmoke
{
    const string Dll = "worldmaps_reader";
    [DllImport(Dll)] static extern uint wm_abi_version();
    [DllImport(Dll)] static extern ulong wm_start(byte[] data, UIntPtr size, int path, uint layers,
        byte[] extra, UIntPtr extraSize, uint fields);
    [DllImport(Dll)] static extern int wm_poll(ulong id);
    [DllImport(Dll)] static extern ulong wm_size(ulong id);
    [DllImport(Dll)] static extern UIntPtr wm_copy(ulong id, ulong offset, [Out] byte[] bytes, UIntPtr length);
    [DllImport(Dll)] static extern int wm_release(ulong id);

    // The result bytes of a read from memory, as the C interface gives them.
    static byte[] Raw(byte[] data, uint layers)
    {
        ulong job = wm_start(data, (UIntPtr)data.Length, 0, layers, null, UIntPtr.Zero, 0);
        if (job == 0) throw new Exception("Raw start");
        int state;
        while ((state = wm_poll(job)) == 0) Thread.Sleep(1);
        var bytes = new byte[checked((int)wm_size(job))];
        if (wm_copy(job, 0, bytes, (UIntPtr)bytes.Length).ToUInt64() != (ulong)bytes.Length || state != 1)
            throw new Exception("Raw read");
        wm_release(job);
        return bytes;
    }

    // The C# lines of docs/game-map-data.md ("Read tiles in a game") and docs/native.md, in
    // their order; the lines that take the result out are the test's own.
    static async Task<int[]> DocumentedAnchors(string path, CancellationToken token)
    {
        var found = new System.Collections.Generic.List<int>();
        // Inside an async method, with a CancellationToken named token
        MapTile tile = await MapReader.ReadAsync(path, MapLayers.Segments | MapLayers.Header, token);
        int next = 0;
        for (int f = 0; f < tile.Features.Length; f++)
        {
            MapFeature row = tile.Features[f];
            int first = row.FirstHeight;
            int last = f + 1 < tile.Features.Length ? tile.Features[f + 1].FirstHeight : tile.Heights.Length;
            if (row.Layer != 2 || first == last) continue; // no heights: every vertex is on the ground
            foreach (bool atEnd in new[] { false, true })
            {
                int cut = atEnd ? row.EndCut : row.StartCut;
                if (cut == 0 || tile.Heights[atEnd ? last - 1 : first] == 0) continue;
                int centimetres = tile.CutAnchors[next], dx = tile.CutAnchors[next + 1], dy = tile.CutAnchors[next + 2];
                next += 3;
                // -1 cm: no anchor; else the deck reaches the ground at the cut point + (dx, dy).
                found.AddRange(new[] { f, atEnd ? 1 : 0, centimetres, dx, dy });
            }
        }
        if (next != tile.CutAnchors.Length) throw new Exception("Cut ends left without an anchor");
        return found.ToArray();
    }

    // The C# lines of reader/README.md, in their order, one block per method; the lines
    // around them are the test's own.
    static async Task<int> DocumentedRead(string path, CancellationToken token)
    {
        // Inside an async method, with a CancellationToken named token
        MapTile tile = await MapReader.ReadAsync(path, MapLayers.Segments, token);
        // Access Unity objects here, after awaiting on the Unity context.
        return tile.Features.Length;
    }

    static async Task DocumentedStop(string path)
    {
        using (var stop = new CancellationTokenSource())
        {
            // Inside an async method; stop is the component's CancellationTokenSource
            Task<MapTile> pending = MapReader.ReadAsync(path, MapLayers.All, stop.Token);
            stop.Cancel();
            try { await pending; } catch (OperationCanceledException) { }
        }
    }

    // Compiled only: it needs a published snapshot named alps-01.
    static async Task DocumentedCompanions(string localSnapshots, CancellationToken token)
    {
        var region = MapReader.Pin(localSnapshots, "alps-01");
        var tile = await region.ReadAsync(null, 0, 0, MapLayers.Segments,
            MapFields.StreetNames | MapFields.Places, token);
        if (tile.StreetNames != null)
            foreach (var name in tile.StreetNames) { /* name may be null */ }
    }

    static void CheckDocumentedReaderLines()
    {
        string path = "testdata/golden/tile_anchors.city.parquet";
        if (DocumentedRead(path, CancellationToken.None).GetAwaiter().GetResult() == 0)
            throw new Exception("Documented read");
        DocumentedStop(path).GetAwaiter().GetResult();
        Console.WriteLine("The C# lines of the reader's documents compile and run");
    }

    // A deck cut at a border: its anchor and listed row, the header for the credit, and the
    // result without the request unchanged.
    static async Task CheckHeaderFacts(string root)
    {
        var documented = await DocumentedAnchors(Path.Combine(root, "anchors.city.parquet"), CancellationToken.None);
        if (!documented.SequenceEqual(new[] { 7, 1, 42000, 3000, 2939 }))
            throw new Exception("Documented anchors: " + string.Join(", ", documented));
        var golden = await DocumentedAnchors("testdata/golden/tile_anchors.city.parquet", CancellationToken.None);
        if (!golden.SequenceEqual(new[] { 0, 0, 300, -30, 0, 0, 1, 547, 30, 40, 1, 1, 300, 0, 30,
                                          2, 1, -1, 0, 0, 4, 1, 400, 40, 0 }))
            throw new Exception("Documented anchors of the golden tile: " + string.Join(", ", golden));
        if (wm_abi_version() != 1) throw new Exception("ABI version");
        string path = Path.Combine(root, "anchors.city.parquet");
        var tile = await MapReader.ReadAsync(path, MapLayers.Segments | MapLayers.Header);
        if (!tile.CutAnchors.SequenceEqual(new[] { 42000, 3000, 2939 }) ||
            !tile.AnchorlessRows.SequenceEqual(new[] { 7 }) || tile.Features.Length != 8 ||
            tile.Features[7].EndCut != 1)
            throw new Exception("Header facts");
        foreach (var key in new[] { "\"tile\":", "\"release\":", "\"license\":", "\"attribution\":",
                                    "\"cut_anchors\": [42000, 3000, 2939]" })
            if (!tile.Header.Contains(key)) throw new Exception("Header text lacks " + key);
        var plain = await MapReader.ReadAsync(path, MapLayers.Segments);
        if (plain.CutAnchors != null || plain.AnchorlessRows != null || plain.Header != null ||
            !plain.XY.SequenceEqual(tile.XY))
            throw new Exception("Header facts without the request");
        var none = await MapReader.ReadAsync(Path.Combine(root, "mixed.city.parquet"), MapLayers.All | MapLayers.Header);
        if (none.CutAnchors.Length != 0 || none.AnchorlessRows.Length != 0 || !none.Header.Contains("\"tile\":"))
            throw new Exception("Header facts of a tile without anchors");
        foreach (var name in new[] { "anchors", "mixed", "graph", "empty" })
        {
            byte[] data = File.ReadAllBytes(Path.Combine(root, name + ".city.parquet"));
            foreach (uint layers in new uint[] { 0, 2, 2047 })
            {
                byte[] without = Raw(data, layers), with = Raw(data, layers | 0x80000000u);
                if (with.Length <= without.Length || !with.Take(without.Length).SequenceEqual(without))
                    throw new Exception("Result changed by the header request: " + name);
            }
        }
        Console.WriteLine("Header facts, anchors and the result without the request OK");
    }

    // Every tile of a pinned snapshot read with the header facts through the snapshot gives
    // the anchors, listed rows, header and coordinates of the same read of its file; without
    // the request it gives none. The snapshot must hold a cut end off the ground.
    static async Task CheckPinnedHeaderFacts(MapSnapshot pinned, string folder)
    {
        int tiles = 0, anchors = 0;
        foreach (string file in Directory.GetFiles(Path.Combine(folder, "tiles"), "*.city.parquet"))
        {
            string[] ij = Path.GetFileName(file).Split('.')[0].Split('_');
            int i = int.Parse(ij[0]), j = int.Parse(ij[1]);
            var through = await pinned.ReadAsync(null, i, j, MapLayers.Segments | MapLayers.Header);
            var direct = await MapReader.ReadAsync(file, MapLayers.Segments | MapLayers.Header);
            if (!through.CutAnchors.SequenceEqual(direct.CutAnchors) ||
                !through.AnchorlessRows.SequenceEqual(direct.AnchorlessRows) ||
                through.Header != direct.Header || !through.XY.SequenceEqual(direct.XY))
                throw new Exception("Header facts through the snapshot: " + file);
            var plain = await pinned.ReadAsync(null, i, j, MapLayers.Segments);
            if (plain.CutAnchors != null || plain.AnchorlessRows != null || plain.Header != null ||
                !plain.XY.SequenceEqual(through.XY))
                throw new Exception("Header facts without the request through the snapshot: " + file);
            tiles++;
            anchors += through.CutAnchors.Length / 3;
        }
        if (anchors == 0) throw new Exception("No cut end off the ground in the snapshot");
        Console.WriteLine("Header facts through the pinned snapshot equal the files': " + tiles +
            " tiles, " + anchors + " cut anchors");
    }

    static void Main(string[] args) { Check(args[0],args.Length>1?args[1]:null).GetAwaiter().GetResult();
        CheckDocumentedReaderLines();
        if(args.Length>2){
            using (var pinned = MapReader.Pin(args[2], "trial1")) {
                var point = pinned.ReadAsync(null,0,0,MapLayers.None,MapFields.Places).GetAwaiter().GetResult();
                if(point.Places.Length!=2) throw new Exception("Pin");
                CheckPinnedHeaderFacts(pinned, Path.Combine(args[2], "trial1")).GetAwaiter().GetResult();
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
        await CheckHeaderFacts(root);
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
