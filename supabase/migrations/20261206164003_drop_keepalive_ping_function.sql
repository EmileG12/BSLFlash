-- The scheduled keep-alive workflow (.github/workflows/keepalive-ping.yml) was
-- its only caller, and it has been removed. Nothing else calls this function,
-- and it was granted to anon, so drop it rather than leave an unused
-- anonymously callable RPC in the API.

drop function if exists public.keepalive_ping();
