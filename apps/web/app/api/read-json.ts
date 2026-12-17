export async function readJson(
  request: Request | Response,
  maxInput: number,
  timeout: AbortSignal,
) {
  if (Number(request.headers.get("content-length")) > maxInput) {
    void request.body?.cancel().catch(() => {});
    return { error: 413 } as const;
  }
  const reader = request.body?.getReader();
  if (!reader) return { error: 400 } as const;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let json = "";

  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  timeout.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      timeout.throwIfAborted();
      const { done, value } = await reader.read();
      timeout.throwIfAborted();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxInput) return { error: 413 } as const;
      json += decoder.decode(value, { stream: true });
    }
    return { data: JSON.parse(json + decoder.decode()) as unknown };
  } catch {
    return { error: 400 } as const;
  } finally {
    timeout.removeEventListener("abort", cancel);
    cancel();
  }
}
