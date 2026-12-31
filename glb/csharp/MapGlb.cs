using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace TerraBake
{
    // The look of a GLB: one flat colour a surface, or one of the viewer's looks in its own materials.
    public enum GlbStyle { Plain, Natural, Model }

    public struct GlbOptions
    {
        // Places in 16 bits: a smaller file, which only programs with KHR_mesh_quantization open.
        public bool Small;
        // Also the template trees of forests, which no file of a map stores.
        public bool TemplateTrees;
        // Without the city file and the terrain file inside, from which the TerraBake viewer draws all looks.
        public bool ShapesOnly;
        // Give each visible feature its own named object and mesh.
        public bool Editable;
        public GlbStyle Style;
        // 0 for one per processor. The GLB does not depend on it.
        public int Threads;
    }

    public struct GlbNotice
    {
        // "NOTICE.txt" or "terrain.NOTICE.txt": the end of its file name, behind the GLB's and a dot.
        public string Name, Text;
    }

    // A map as a GLB, with the notices that go with it wherever it goes.
    public sealed class MapGlb
    {
        public readonly byte[] Bytes;
        // JSON: what was drawn and left out, by layer.
        public readonly string Report;
        public readonly GlbNotice[] Notices;

        internal MapGlb(byte[] bytes, string report, GlbNotice[] notices)
        {
            Bytes = bytes;
            Report = report;
            Notices = notices;
        }
    }

    public static class GlbExporter
    {
        const string Dll = "terrabake_glb";
        const CallingConvention C = CallingConvention.Cdecl;
        const uint Glb = 0, Report = 1, Message = 2, Notices = 16;

        [UnmanagedFunctionPointer(C)]
        delegate void Completion(IntPtr context, int state);
        static readonly Completion Notify = OnCompleted;

        [DllImport(Dll, CallingConvention = C)] static extern uint tbg_abi_version();
        [DllImport(Dll, CallingConvention = C)]
        static extern ulong tbg_start(byte[] city, UIntPtr citySize, byte[] terrain, UIntPtr terrainSize,
            uint flags, uint threads, Completion notify, IntPtr context);
        [DllImport(Dll, CallingConvention = C)] static extern int tbg_cancel(ulong id);
        [DllImport(Dll, CallingConvention = C)] static extern ulong tbg_size(ulong id, uint part);
        [DllImport(Dll, CallingConvention = C)]
        static extern UIntPtr tbg_copy(ulong id, uint part, ulong offset, [Out] byte[] bytes, UIntPtr length);
        [DllImport(Dll, CallingConvention = C)] static extern int tbg_release(ulong id);

        // The bytes of a city file and of its terrain file (null for a flat map) into a GLB.
        // Throws InvalidDataException with the library's message when there can be none, and
        // OperationCanceledException after a cancel. Both arrays may be changed once the call has
        // returned its task.
        public static async Task<MapGlb> ExportAsync(byte[] city, byte[] terrain,
            GlbOptions options = default(GlbOptions), CancellationToken token = default(CancellationToken))
        {
            token.ThrowIfCancellationRequested();
            if (city == null || city.Length == 0) throw new ArgumentException("Empty city file");
            if (options.Threads < 0) throw new ArgumentException("Negative number of threads");
            if (tbg_abi_version() != 1)
                throw new NotSupportedException("Install terrabake_glb.dll from the same package as MapGlb.cs.");
            uint flags = (options.Small ? 1u : 0u) | (options.TemplateTrees ? 2u : 0u) |
                (options.ShapesOnly ? 4u : 0u) | (options.Editable ? 8u : 0u) |
                (options.Style == GlbStyle.Natural ? 16u : options.Style == GlbStyle.Model ? 32u : 0u);
            var export = new Pending();
            long submitted = 0;
            using (token.Register(() =>
            {
                long id = Interlocked.Read(ref submitted);
                if (id != 0) tbg_cancel(unchecked((ulong)id));
            }))
            {
                try
                {
                    lock (Gate)
                    {
                        if (unloading) throw new InvalidOperationException("The application domain is unloading");
                        export.Context = GCHandle.Alloc(export.Signal);
                        export.Job = tbg_start(city, (UIntPtr)city.Length, terrain,
                            (UIntPtr)(terrain == null ? 0 : terrain.Length), flags, (uint)options.Threads,
                            Notify, GCHandle.ToIntPtr(export.Context));
                        if (export.Job == 0) throw new InvalidOperationException("Too many exports at a time");
                        Exports.Add(export);
                    }
                    ulong job = export.Job;
                    Interlocked.Exchange(ref submitted, unchecked((long)job));
                    if (token.IsCancellationRequested) tbg_cancel(job);
                    // The copy runs off the caller's thread. A cancel never skips the wait for the
                    // job's end.
                    return await export.Signal.Task.ContinueWith(t => Collect(job, t.Result, token),
                        CancellationToken.None, TaskContinuationOptions.None, TaskScheduler.Default).ConfigureAwait(false);
                }
                finally
                {
                    lock (Gate) Exports.Remove(export);
                    export.Release();
                }
            }
        }

        static MapGlb Collect(ulong job, int state, CancellationToken token)
        {
            if (state == 3) throw new OperationCanceledException(token);
            if (state != 1) throw new InvalidDataException(Text(job, Message));
            var notices = new List<GlbNotice>();
            for (uint part = Notices; tbg_size(job, part) != 0; part += 2)
                notices.Add(new GlbNotice { Name = Text(job, part), Text = Text(job, part + 1) });
            return new MapGlb(Bytes(job, Glb), Text(job, Report), notices.ToArray());
        }

        static byte[] Bytes(ulong job, uint part)
        {
            ulong size = tbg_size(job, part);
            // The most bytes a .NET array holds.
            if (size > 0x7FFFFFC7) throw new InvalidDataException("The GLB is larger than an array can be: " +
                "export the tiles of the set, or use the program terrabake-glb");
            var bytes = new byte[size];
            if (tbg_copy(job, part, 0, bytes, (UIntPtr)size).ToUInt64() != size)
                throw new InvalidDataException("Incomplete export");
            return bytes;
        }

        static string Text(ulong job, uint part)
        {
            return Encoding.UTF8.GetString(Bytes(job, part));
        }

#if UNITY_5_3_OR_NEWER
        [AOT.MonoPInvokeCallback(typeof(Completion))]
#endif
        static void OnCompleted(IntPtr context, int state)
        {
            // Runs on the library's worker, which tbg_release joins: only signal here.
            ((TaskCompletionSource<int>)GCHandle.FromIntPtr(context).Target).TrySetResult(state);
        }

        // An export this domain has started and not yet released: its end, the handle the library
        // passes back to OnCompleted, and its job.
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
                if (Job != 0) tbg_release(Job);
                if (Context.IsAllocated) Context.Free();
            }
        }

        static readonly object Gate = new object();
        static readonly HashSet<Pending> Exports = new HashSet<Pending>();
        static bool unloading;

        static GlbExporter()
        {
            AppDomain.CurrentDomain.DomainUnload += (sender, e) => ReleaseAll();
        }

        // Before this domain is unloaded (a script reload, leaving play mode): refuses new exports,
        // cancels every pending one, waits for its end and releases it, so that the library never
        // calls into the unloaded domain.
        static void ReleaseAll()
        {
            Pending[] all;
            lock (Gate)
            {
                unloading = true;
                all = new Pending[Exports.Count];
                Exports.CopyTo(all);
                Exports.Clear();
            }
            foreach (var export in all) tbg_cancel(export.Job);
            foreach (var export in all)
            {
                export.Signal.Task.Wait();
                export.Release();
            }
        }
    }
}
