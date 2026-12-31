const TELEGRAM_MAX_CHUNK = 3500;

function getTelegramToken(): string {
  const token = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  if (!token) {
    throw new Error("Missing TELEGRAM_BOT_TOKEN environment variable.");
  }
  return token;
}

/**
 * Splits a long plain-text message into <=3500-character chunks on newline
 * boundaries so Telegram never rejects oversized messages.
 */
export function chunkPlainText(text: string, maxLen = TELEGRAM_MAX_CHUNK): string[] {
  const clean = String(text || "").trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const chunks: string[] = [];
  const lines = clean.split("\n");
  let current = "";

  for (const line of lines) {
    if (line.length > maxLen) {
      if (current.trim()) {
        chunks.push(current.trim());
        current = "";
      }
      for (let i = 0; i < line.length; i += maxLen) {
        chunks.push(line.slice(i, i + maxLen));
      }
      continue;
    }

    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > maxLen) {
      chunks.push(current.trim());
      current = line;
    } else {
      current = candidate;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks;
}

async function postTelegramSendMessage(
  token: string,
  chatId: string | number,
  text: string
): Promise<void> {
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: String(chatId),
          text,
          disable_web_page_preview: true,
        }),
      });

      if (res.ok) return;

      const body = await res.text();
      lastError = new Error(`Telegram sendMessage failed (${res.status}): ${body}`);
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw lastError;
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }

    await new Promise((r) => setTimeout(r, attempt * 600));
  }

  throw lastError || new Error("Telegram sendMessage failed after retries.");
}

/**
 * Sends plain text to Telegram (no Markdown/HTML parse_mode so @handles, _, &
 * never trigger parse errors). Auto-chunks messages > 3500 chars.
 */
export async function sendPlainText(
  chatId: string | number,
  text: string
): Promise<void> {
  const token = getTelegramToken();
  const chunks = chunkPlainText(text, TELEGRAM_MAX_CHUNK);
  for (const chunk of chunks) {
    await postTelegramSendMessage(token, chatId, chunk);
  }
}

/**
 * Downloads a Telegram voice note (.ogg) by file_id and returns base64 + mimeType.
 */
export async function downloadVoiceBase64(fileId: string): Promise<{
  audioBase64: string;
  audioMimeType: string;
}> {
  const token = getTelegramToken();
  const fileMetaRes = await fetch(
    `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`
  );

  if (!fileMetaRes.ok) {
    const errText = await fileMetaRes.text();
    throw new Error(`Telegram getFile failed (${fileMetaRes.status}): ${errText}`);
  }

  const fileMeta = (await fileMetaRes.json()) as {
    ok: boolean;
    result?: { file_path?: string };
  };

  const filePath = fileMeta.result?.file_path;
  if (!fileMeta.ok || !filePath) {
    throw new Error("Telegram getFile returned no file_path.");
  }

  const audioRes = await fetch(
    `https://api.telegram.org/file/bot${token}/${filePath}`
  );
  if (!audioRes.ok) {
    throw new Error(`Telegram audio download failed (${audioRes.status}).`);
  }

  const arrayBuffer = await audioRes.arrayBuffer();
  const audioBase64 = Buffer.from(arrayBuffer).toString("base64");

  return {
    audioBase64,
    audioMimeType: "audio/ogg",
  };
}
