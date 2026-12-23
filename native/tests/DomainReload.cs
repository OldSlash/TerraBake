// Unloads an application domain while three reads of the C# adapter are pending in it, then
// checks that the reader holds no job of that domain and that a read from a new domain
// succeeds. Usage: DomainReload.exe CITY_FILE, with a file large enough that its reads still
// run when the domain is unloaded, and terrabake_reader.dll beside the program.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using TerraBake;

public sealed class Reads : MarshalByRefObject
{
    Task<MapTile>[] pending;

    // Starts three reads and returns while they run: the number still running.
    public int Start(string path)
    {
        pending = new Task<MapTile>[3];
        for (int k = 0; k < pending.Length; k++)
            pending[k] = MapReader.ReadAsync(path, MapLayers.All);
        int running = 0;
        foreach (var read in pending)
            if (!read.IsCompleted) running++;
        return running;
    }

    public int Read(string path)
    {
        return MapReader.ReadAsync(path, MapLayers.All).GetAwaiter().GetResult().Features.Length;
    }
}

static class DomainReload
{
    const string Dll = "terrabake_reader";
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)]
    static extern ulong tbr_start(byte[] data, UIntPtr size, int path, uint layers, IntPtr extra,
        UIntPtr extraSize, uint fields);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] static extern int tbr_poll(ulong id);
    [DllImport(Dll, CallingConvention = CallingConvention.Cdecl)] static extern int tbr_release(ulong id);

    static Reads Open(AppDomain domain)
    {
        return (Reads)domain.CreateInstanceAndUnwrap(typeof(Reads).Assembly.FullName, typeof(Reads).FullName);
    }

    static AppDomain Domain(string name)
    {
        var setup = new AppDomainSetup { ApplicationBase = AppDomain.CurrentDomain.BaseDirectory };
        return AppDomain.CreateDomain(name, null, setup);
    }

    // The reader keeps at most 32 unreleased handles: taking all 32 shows that no job of the
    // unloaded domain is left in it.
    static int FreeHandles(byte[] path)
    {
        var held = new List<ulong>();
        try
        {
            while (held.Count < 40)
            {
                ulong job = tbr_start(path, (UIntPtr)path.Length, 1, 0, IntPtr.Zero, UIntPtr.Zero, 0);
                if (job == 0) break;
                held.Add(job);
                while (tbr_poll(job) == 0) Thread.Sleep(1);
            }
            return held.Count;
        }
        finally
        {
            foreach (ulong job in held) tbr_release(job);
        }
    }

    static int Main(string[] args)
    {
        string path = Path.GetFullPath(args[0]);
        var first = Domain("reads");
        int running = Open(first).Start(path);
        Console.WriteLine("Reads pending at the unload: " + running);
        AppDomain.Unload(first);
        Console.WriteLine("Domain unloaded without a fault");
        int free = FreeHandles(Encoding.UTF8.GetBytes(path));
        Console.WriteLine("Reader handles free after the unload: " + free + " of 32");
        var second = Domain("again");
        int features = Open(second).Read(path);
        AppDomain.Unload(second);
        Console.WriteLine("Read from a new domain: " + features + " features");
        if (running != 3 || free != 32 || features == 0)
        {
            Console.WriteLine("Domain reload FAILED");
            return 1;
        }
        Console.WriteLine("Domain reload OK");
        return 0;
    }
}
