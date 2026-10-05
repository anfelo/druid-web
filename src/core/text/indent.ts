/** Indent/outdent the selected logical lines, keeping the selection on the content. */
export function indentText(text: string, start: number, end: number, outdent = false) {
  const lineStart = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1
  const lastIncluded = end > start && text[end - 1] === '\n' ? end - 1 : end
  const nextBreak = text.indexOf('\n', lastIncluded)
  const lineEnd = nextBreak < 0 ? text.length : nextBreak
  const lines = text.slice(lineStart, lineEnd).split('\n')
  let delta = 0
  let firstDelta = 0
  const replacement = lines.map((line, i) => {
    const removed = outdent ? (line.match(/^(?:\t| {1,2})/)?.[0].length ?? 0) : 0
    const change = outdent ? -removed : 2
    delta += change
    if (i === 0) firstDelta = change
    return outdent ? line.slice(removed) : `  ${line}`
  }).join('\n')
  return {
    text: text.slice(0, lineStart) + replacement + text.slice(lineEnd),
    start: Math.max(lineStart, start + firstDelta),
    end: Math.max(lineStart, end + (start === end ? firstDelta : delta)),
  }
}
