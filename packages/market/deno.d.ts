// The few Deno globals the Edge Functions use, so `tsc` can check them from Node (Supabase runs them on Deno).
declare namespace Deno {
  const env: { get(key: string): string | undefined };
  function serve(handler: (req: Request) => Response | Promise<Response>): unknown;
}
