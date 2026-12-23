using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace TerraBake
{
    [Flags]
    public enum MapLayers : uint
    {
        None = 0, Buildings = 1, Segments = 2, WaterAreas = 4, WaterLines = 8,
        GreenAreas = 16, Trees = 32, Walls = 64, LandUse = 128, RoadPoints = 256,
        TerrainPoints = 512, Infrastructure = 1024, All = 2047,
        // Not a layer: also read the header facts (MapTile.CutAnchors, AnchorlessRows, Header).
        Header = 0x80000000
    }

    [Flags]
    public enum MapFields : uint
    {
        None = 0, StreetNames = 1, Places = 2, RoofShape = 4, FacadeMaterial = 8, Floors = 16,
        BuildingNames = 32, SpeedLimits = 64, ProhibitedTransitions = 128, OperatingStatus = 256, All = 511
    }

    public struct PlaceSource
    {
        public string Dataset, License, RecordId;
    }

    public struct Place
    {
        public string Id, Category, Name;
        public int X, Y;
        public PlaceSource[] Sources;
    }

    public struct PlaceStatus
    {
        public string Id, Status;
        public PlaceSource[] Sources;
    }

    public struct MapFeature
    {
        public int Layer, Kind, Block, HeightDm, MinHeightDm, HeightSource, Marking, StartCut, EndCut;
        public int RoadClass, Subclass, FirstPart, FirstSpan, FirstNode, FirstHeight;
        public bool HasParts, OneWay;
        public ulong? LineKey;
        public uint PieceStartDm;
    }

    public sealed class MapTile
    {
        public readonly double UnitMetres, LongitudeOrigin, LatitudeOrigin, Scale;
        public readonly int[] VerifiedGroups, Parts, XY, Spans, Nodes, Heights;
        public readonly MapFeature[] Features;
        public readonly MapFields Available, Loaded;
        public readonly string[] StreetNames, RoofShape, FacadeMaterial;
        public readonly int?[] Floors;
        public readonly Place[] Places;
        public readonly string[] BuildingNames, SpeedLimitsJson, ProhibitedTransitionsJson;
        public readonly PlaceStatus?[] OperatingStatus;
        // With MapLayers.Header only, else null: three integers per cut end off the ground
        // (centimetres to the ground anchor, its x and y less the cut point's), the segment
        // rows anchored at their own ends, and the file's header as JSON.
        public readonly int[] CutAnchors, AnchorlessRows;
        public readonly string Header;

        private static int Count(BinaryReader b)
        {
            int n = b.ReadInt32();
            if (n < 0 || n > (b.BaseStream.Length - b.BaseStream.Position) / 4)
                throw new InvalidDataException("Invalid field length");
            return n;
        }
        private static string Text(BinaryReader b)
        {
            int n = b.ReadInt32();
            if (n == -1) return null;
            if (n < 0 || n > b.BaseStream.Length - b.BaseStream.Position)
                throw new InvalidDataException("Invalid text length");
            return Encoding.UTF8.GetString(b.ReadBytes(n));
        }
        private static string[] Strings(BinaryReader b)
        {
            var values = new string[Count(b)];
            for (int i = 0; i < values.Length; ++i) values[i] = Text(b);
            return values;
        }

        private static int[] ArrayOfInts(BinaryReader b)
        {
            int n = b.ReadInt32();
            if (n < 0 || n > (b.BaseStream.Length - b.BaseStream.Position) / 4)
                throw new InvalidDataException("Invalid array length");
            int[] values = new int[n];
            for (int i = 0; i < n; i++) values[i] = b.ReadInt32();
            return values;
        }

        internal MapTile(BinaryReader b, bool header)
        {
            UnitMetres = b.ReadDouble();
            LongitudeOrigin = b.ReadDouble();
            LatitudeOrigin = b.ReadDouble();
            Scale = b.ReadDouble();
            VerifiedGroups = ArrayOfInts(b);
            int words = b.ReadInt32();
            if (words < 0 || words % 21 != 0 || words > (b.BaseStream.Length - b.BaseStream.Position) / 4)
                throw new InvalidDataException("Invalid feature length");
            Features = new MapFeature[words / 21];
            for (int i = 0; i < Features.Length; i++)
            {
                MapFeature f = new MapFeature();
                f.Layer = b.ReadInt32(); f.Kind = b.ReadInt32(); f.Block = b.ReadInt32();
                f.HeightDm = b.ReadInt32(); f.MinHeightDm = b.ReadInt32(); f.HeightSource = b.ReadInt32();
                f.HasParts = b.ReadInt32() != 0; f.Marking = b.ReadInt32();
                f.StartCut = b.ReadInt32(); f.EndCut = b.ReadInt32();
                bool line = b.ReadInt32() != 0;
                ulong key = b.ReadUInt64();
                if (line) f.LineKey = key;
                f.PieceStartDm = b.ReadUInt32();
                f.RoadClass = b.ReadInt32(); f.Subclass = b.ReadInt32(); f.OneWay = b.ReadInt32() != 0;
                f.FirstPart = b.ReadInt32(); f.FirstSpan = b.ReadInt32();
                f.FirstNode = b.ReadInt32(); f.FirstHeight = b.ReadInt32();
                Features[i] = f;
            }
            Parts = ArrayOfInts(b); XY = ArrayOfInts(b); Spans = ArrayOfInts(b);
            Nodes = ArrayOfInts(b); Heights = ArrayOfInts(b);
            Available = (MapFields)b.ReadUInt32();
            if (Available != 0) Loaded = (MapFields)b.ReadUInt32();
            if ((Loaded & MapFields.StreetNames) != 0) StreetNames = Strings(b);
            if ((Loaded & MapFields.Places) != 0)
            {
                Places = new Place[Count(b)];
                for (int i = 0; i < Places.Length; i++)
                {
                    var p = new Place { Id = Text(b), X = b.ReadInt32(), Y = b.ReadInt32(),
                        Category = Text(b), Name = Text(b), Sources = new PlaceSource[Count(b)] };
                    for (int j = 0; j < p.Sources.Length; j++)
                        p.Sources[j] = new PlaceSource { Dataset = Text(b), License = Text(b), RecordId = Text(b) };
                    Places[i] = p;
                }
            }
            if ((Loaded & MapFields.RoofShape) != 0) RoofShape = Strings(b);
            if ((Loaded & MapFields.FacadeMaterial) != 0) FacadeMaterial = Strings(b);
            if ((Loaded & MapFields.Floors) != 0)
            {
                Floors = new int?[Count(b)];
                for (int i = 0; i < Floors.Length; ++i)
                {
                    int value = b.ReadInt32();
                    if (value >= 0) Floors[i] = value;
                }
            }
            if ((Loaded & MapFields.BuildingNames) != 0) BuildingNames = Strings(b);
            if ((Loaded & MapFields.SpeedLimits) != 0) SpeedLimitsJson = Strings(b);
            if ((Loaded & MapFields.ProhibitedTransitions) != 0) ProhibitedTransitionsJson = Strings(b);
            if ((Loaded & MapFields.OperatingStatus) != 0)
            {
                OperatingStatus = new PlaceStatus?[Count(b)];
                for (int i = 0; i < OperatingStatus.Length; i++)
                {
                    string id = Text(b);
                    if (id == null) continue;
                    var s = new PlaceStatus { Id = id, Status = Text(b), Sources = new PlaceSource[Count(b)] };
                    for (int j = 0; j < s.Sources.Length; j++)
                        s.Sources[j] = new PlaceSource { Dataset = Text(b), License = Text(b), RecordId = Text(b) };
                    OperatingStatus[i] = s;
                }
            }
            if (header)
            {
                CutAnchors = ArrayOfInts(b);
                AnchorlessRows = ArrayOfInts(b);
                Header = Text(b);
            }
            if (b.BaseStream.Position != b.BaseStream.Length)
                throw new InvalidDataException("Incompatible tile result");
        }
    }

    public sealed class MapSnapshot : IDisposable
    {
        public readonly string Id;
        public readonly MapFields Available;
        private readonly MapReader.SnapshotHandle handle;

        internal MapSnapshot(MapReader.SnapshotHandle handle, string id, MapFields available)
        {
            Id = id;
            Available = available;
            this.handle = handle;
        }

        public void Dispose() { handle.Dispose(); }

        public Task<MapTile> ReadAsync(int? strip, int i, int j, MapLayers layers,
            MapFields fields = MapFields.None, CancellationToken token = default(CancellationToken))
        {
            return MapReader.ReadSnapshot(handle, strip, i, j, layers, fields, token);
        }
    }

    public static class MapReader
    {
        const string Dll = "terrabake_reader";
        const CallingConvention C = CallingConvention.Cdecl;
        [DllImport(Dll, CallingConvention = C)] static extern uint tbr_abi_version();
        [DllImport(Dll, CallingConvention = C)] static extern int tbr_verify_city(byte[] data, UIntPtr length);

        public static bool VerifyCity(byte[] bytes)
        {
            return bytes != null && bytes.Length > 0 && tbr_verify_city(bytes, (UIntPtr)bytes.Length) == 1;
        }
        [UnmanagedFunctionPointer(C)]
        delegate void Completion(IntPtr context, int state);
        static readonly Completion Notify = OnCompleted;

        [DllImport(Dll, CallingConvention = C)]
        static extern ulong tbr_start_notify(byte[] data, UIntPtr size, int path, uint layers,
            byte[] extra, UIntPtr extraSize, uint fields, Completion notify, IntPtr context);
        [DllImport(Dll, CallingConvention = C)] static extern int tbr_cancel(ulong id);
        [DllImport(Dll, CallingConvention = C)] static extern ulong tbr_size(ulong id);
        [DllImport(Dll, CallingConvention = C)] static extern UIntPtr tbr_copy(ulong id, ulong offset, [Out] byte[] bytes, UIntPtr length);
        [DllImport(Dll, CallingConvention = C)] static extern int tbr_release(ulong id);

        internal sealed class SnapshotHandle : SafeHandle
        {
            public SnapshotHandle() : base(IntPtr.Zero, true) {}
            public override bool IsInvalid { get { return handle == IntPtr.Zero; } }
            protected override bool ReleaseHandle() { return tbr_snapshot_release(handle) == 1; }
        }

        [DllImport(Dll, CallingConvention = C)]
        static extern SnapshotHandle tbr_snapshot_open(byte[] folder, UIntPtr length, byte[] manifest,
            UIntPtr size, uint flags, out uint fields);
        [DllImport(Dll, CallingConvention = C)]
        static extern int tbr_snapshot_release(IntPtr snapshot);
        [DllImport(Dll, CallingConvention = C)]
        static extern ulong tbr_snapshot_read(SnapshotHandle snapshot,
            int grid, int strip, int i, int j, uint layers, uint fields, Completion notify, IntPtr context);

        public static MapSnapshot Pin(string root, string dataset)
        {
            return Pin(root, dataset, true);
        }

        // Disable tile identity checks only for trusted, immutable local inputs.
        public static MapSnapshot Pin(string root, string dataset, bool verifyTiles)
        {
            if (!System.Text.RegularExpressions.Regex.IsMatch(dataset, @"\A[A-Za-z0-9][A-Za-z0-9_-]{0,95}\z"))
                throw new ArgumentException("Invalid dataset ID");
            root = Path.GetFullPath(root);
            string path = Path.Combine(root, dataset);
            byte[] manifest = File.ReadAllBytes(Path.Combine(path, "manifest.json"));
            byte[] folder = Encoding.UTF8.GetBytes(path);
            uint fields;
            SnapshotHandle handle;
            try
            {
                handle = tbr_snapshot_open(folder, (UIntPtr)folder.Length, manifest,
                    (UIntPtr)manifest.Length, verifyTiles ? 0u : 1u, out fields);
            }
            catch (EntryPointNotFoundException e)
            {
                throw new NotSupportedException("Install terrabake_reader.dll from the same package as MapReader.cs.", e);
            }
            if (handle.IsInvalid)
            {
                handle.Dispose();
                throw new InvalidDataException("Incompatible map snapshot");
            }
            return new MapSnapshot(handle, dataset, (MapFields)fields);
        }

        public static Task<MapTile> ReadAsync(string path, MapLayers layers, CancellationToken token = default(CancellationToken))
        {
            return Read(Encoding.UTF8.GetBytes(path), 1, layers, token, null, 0);
        }

        public static Task<MapTile> ReadAsync(byte[] data, MapLayers layers, CancellationToken token = default(CancellationToken))
        {
            return Read(data, 0, layers, token, null, 0);
        }

        public static Task<MapTile> ReadAsync(string path, MapLayers layers, string companion,
            MapFields fields, CancellationToken token = default(CancellationToken))
        {
            return Read(Encoding.UTF8.GetBytes(path), 1, layers, token, Encoding.UTF8.GetBytes(companion), (uint)fields);
        }

        public static Task<MapTile> ReadAsync(byte[] data, MapLayers layers, byte[] companion,
            MapFields fields, CancellationToken token = default(CancellationToken))
        {
            return Read(data, 0, layers, token, companion, (uint)fields);
        }

#if UNITY_5_3_OR_NEWER
        [AOT.MonoPInvokeCallback(typeof(Completion))]
#endif
        static void OnCompleted(IntPtr context, int state)
        {
            // Runs on the Rust worker. The owner keeps this handle alive until
            // tbr_release joins that worker. Never call Unity or release here.
            var signal = (TaskCompletionSource<int>)GCHandle.FromIntPtr(context).Target;
            signal.TrySetResult(state);
        }

        internal static Task<MapTile> ReadSnapshot(SnapshotHandle handle, int? strip, int i, int j,
            MapLayers layers, MapFields fields, CancellationToken token)
        {
            return Submit(token, (layers & MapLayers.Header) != 0, context => tbr_snapshot_read(handle,
                strip.HasValue ? 1 : 0, strip.GetValueOrDefault(), i, j,
                (uint)layers, (uint)fields, Notify, context));
        }

        static Task<MapTile> Read(byte[] data, int path, MapLayers layers, CancellationToken token, byte[] extra, uint fields)
        {
            return Submit(token, (layers & MapLayers.Header) != 0, context => {
                if (data == null || data.Length == 0) throw new ArgumentException("Empty tile input");
                return tbr_start_notify(data, (UIntPtr)data.Length, path, (uint)layers, extra,
                    (UIntPtr)(extra == null ? 0 : extra.Length), fields, Notify, context);
            });
        }

        // A read this domain has started and not yet released: its terminal signal, the
        // handle the reader passes back to OnCompleted, and its job.
        sealed class Pending
        {
            public readonly TaskCompletionSource<int> Signal =
                new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);
            public GCHandle Context;
            public ulong Job;
            int released;

            public void Release()
            {
                if (Interlocked.Exchange(ref released, 1) != 0) return;
                if (Job != 0) tbr_release(Job);
                if (Context.IsAllocated) Context.Free();
            }
        }

        static readonly object Gate = new object();
        static readonly HashSet<Pending> Reads = new HashSet<Pending>();
        static bool unloading;

        static MapReader()
        {
            AppDomain.CurrentDomain.DomainUnload += (sender, e) => ReleaseAll();
        }

        // Runs before this domain is unloaded (a script reload, leaving play mode): refuses new
        // reads, cancels every pending one, waits until each has reached its terminal state and
        // releases it, so that the reader never calls into the unloaded domain.
        static void ReleaseAll()
        {
            Pending[] all;
            lock (Gate)
            {
                unloading = true;
                all = new Pending[Reads.Count];
                Reads.CopyTo(all);
                Reads.Clear();
            }
            foreach (var read in all) tbr_cancel(read.Job);
            foreach (var read in all)
            {
                read.Signal.Task.Wait();
                read.Release();
            }
        }

        static async Task<MapTile> Submit(CancellationToken token, bool header, Func<IntPtr, ulong> start)
        {
            token.ThrowIfCancellationRequested();
            if (tbr_abi_version() != 1) throw new NotSupportedException("Reader ABI");
            var read = new Pending();
            long submitted = 0;
            using (token.Register(() =>
            {
                long id = Interlocked.Read(ref submitted);
                if (id != 0) tbr_cancel(unchecked((ulong)id));
            }))
            {
                try
                {
                    lock (Gate)
                    {
                        if (unloading) throw new InvalidOperationException("The application domain is unloading");
                        read.Context = GCHandle.Alloc(read.Signal);
                        try
                        {
                            read.Job = start(GCHandle.ToIntPtr(read.Context));
                        }
                        catch (EntryPointNotFoundException e)
                        {
                            throw new NotSupportedException("Install terrabake_reader.dll from the same package as MapReader.cs.", e);
                        }
                        if (read.Job == 0) throw new InvalidOperationException("Reader busy or invalid input");
                        Reads.Add(read);
                    }
                    ulong job = read.Job;
                    Interlocked.Exchange(ref submitted, unchecked((long)job));
                    if (token.IsCancellationRequested) tbr_cancel(job);
                    // Even an already completed read must decode off the Unity thread.
                    // Cancellation never skips waiting for the terminal notification.
                    return await read.Signal.Task.ContinueWith(t => Decode(job, t.Result, header, token),
                        CancellationToken.None, TaskContinuationOptions.None, TaskScheduler.Default).ConfigureAwait(false);
                }
                finally
                {
                    lock (Gate) Reads.Remove(read);
                    read.Release();
                }
            }
        }

        static MapTile Decode(ulong job, int state, bool header, CancellationToken token)
        {
            token.ThrowIfCancellationRequested();
            if (state == 3) throw new OperationCanceledException(token);
            int n = checked((int)tbr_size(job));
            byte[] bytes = new byte[n];
            if (tbr_copy(job, 0, bytes, (UIntPtr)n).ToUInt64() != (ulong)n)
                throw new InvalidDataException("Incomplete tile result");
            if (state != 1) throw new InvalidDataException(Encoding.UTF8.GetString(bytes));
            using (var reader = new BinaryReader(new MemoryStream(bytes, false)))
            {
                var tile = new MapTile(reader, header);
                token.ThrowIfCancellationRequested();
                return tile;
            }
        }
    }
}
