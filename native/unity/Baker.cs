using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace TerraBake
{
    public static class Baker
    {
        private const string Library = "terrabake_native";
        private const CallingConvention Abi = CallingConvention.Cdecl;
        [DllImport(Library, CallingConvention = Abi)] private static extern uint tb_abi_version();
        [DllImport(Library, CallingConvention = Abi)] private static extern ulong tb_start(byte[] args, UIntPtr length);
        [DllImport(Library, CallingConvention = Abi)] private static extern int tb_poll(ulong job);
        [DllImport(Library, CallingConvention = Abi)] private static extern int tb_cancel(ulong job);
        [DllImport(Library, CallingConvention = Abi)] private static extern ulong tb_size(ulong job);
        [DllImport(Library, CallingConvention = Abi)] private static extern UIntPtr tb_copy(ulong job, ulong offset, [Out] byte[] bytes, UIntPtr length);
        [DllImport(Library, CallingConvention = Abi)] private static extern int tb_release(ulong job);

        public static Task<byte[]> LoadAsync(string path, CancellationToken token = default(CancellationToken))
        {
            return RunAsync(token, "load", path);
        }

        public static async Task<string> BakeAsync(CancellationToken token, params string[] arguments)
        {
            byte[] data = await RunAsync(token, arguments).ConfigureAwait(false);
            return Encoding.UTF8.GetString(data);
        }

        public static Task<string> FetchAsync(CancellationToken token, params string[] arguments)
        {
            return CommandAsync("fetch", token, arguments);
        }

        public static Task<string> FetchTerrainAsync(CancellationToken token, params string[] arguments)
        {
            return CommandAsync("fetch-terrain", token, arguments);
        }

        public static Task<string> WorldAsync(CancellationToken token, params string[] arguments)
        {
            return CommandAsync("world", token, arguments);
        }

        public static Task<string> PublishAsync(CancellationToken token, params string[] arguments)
        {
            return CommandAsync("publish", token, arguments);
        }

        public static Task<string> CommandAsync(string command, CancellationToken token, params string[] arguments)
        {
            var argv = new string[arguments.Length + 1];
            argv[0] = command;
            Array.Copy(arguments, 0, argv, 1, arguments.Length);
            return BakeAsync(token, argv);
        }

        public static async Task<byte[]> RunAsync(CancellationToken token, params string[] arguments)
        {
            token.ThrowIfCancellationRequested();
            if (tb_abi_version() != 1) throw new NotSupportedException("TerraBake ABI mismatch");
            foreach (string arg in arguments)
                if (string.IsNullOrEmpty(arg) || arg.Contains("\0")) throw new ArgumentException("Invalid argument");
            byte[] request = Encoding.UTF8.GetBytes(string.Join("\0", arguments));
            ulong job = tb_start(request, (UIntPtr)request.Length);
            if (job == 0) throw new InvalidOperationException("TerraBake busy or request too large");
            try
            {
                // Complete on a pool thread, including the potentially large map copy.
                using (token.Register(() => tb_cancel(job)))
                {
                    int state;
                    do
                    {
                        await Task.Delay(15).ConfigureAwait(false);
                        state = tb_poll(job);
                    } while (state == 0);
                    if (state == 3) throw new OperationCanceledException(token);
                    if (state < 0) throw new InvalidOperationException("Unknown TerraBake handle");
                    int n = checked((int)tb_size(job));
                    byte[] result = new byte[n];
                    if (tb_copy(job, 0, result, (UIntPtr)n).ToUInt64() != (ulong)n)
                        throw new InvalidOperationException("Incomplete TerraBake result");
                    if (state != 1) throw new InvalidOperationException(Encoding.UTF8.GetString(result));
                    return result;
                }
            }
            finally { tb_release(job); }
        }
    }
}
