// Reads a Server-Sent Events byte stream (fetch's res.body) and yields { event, data } per event.
// Chunks can split anywhere, including in the middle of a multi-byte character (Bengali, emoji),
// so text is decoded in streaming mode and events are only parsed once a blank line ends them.
export async function* readSse(stream) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    // A "\r\n" can be split across two chunks: hold a trailing "\r" back until the next chunk,
    // or it would count as one line end and the "\n" after it as a second (ending the event early).
    const held = buffer.endsWith('\r') ? '\r' : '';
    if (held) buffer = buffer.slice(0, -1);
    buffer = buffer.replace(/\r\n?/g, '\n');
    let end;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const event = parseBlock(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      if (event) yield event;
    }
    buffer += held;
  }
  buffer += decoder.decode();
  const last = parseBlock(buffer.replace(/\r\n?/g, '\n').trim());
  if (last) yield last;
}

function parseBlock(block) {
  let event = '';
  const data = [];
  for (const line of block.split('\n')) {
    if (!line || line.startsWith(':')) continue; // comments / keep-alives
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') data.push(value);
  }
  if (!event && data.length === 0) return null;
  return { event, data: data.join('\n') };
}
