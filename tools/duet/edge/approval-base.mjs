// Small helpers shared by readable.mjs (pages) and sections.mjs (notebook sections).
// Keep the copies in edge/ and tracker-preview/ identical.
export function need(ok, message) {
  if (!ok) throw new Error('Approval text: ' + message)
}
export function onlyKeys(object, allowed) {
  for (const key of Object.keys(object)) {
    need(object[key] === undefined || allowed.includes(key), 'unsupported field ' + key)
  }
}

// Invisible characters are spelled out so they can be seen and copied exactly.
export const showHidden = s => s.replace(/[\u007f-\u00a0\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g,
  c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
export const quote = s => showHidden(JSON.stringify(s))

// Steps through one line. take() returns the match or null, must() insists.
export class Reader {
  constructor(text) { this.text = text; this.at = 0 }
  take(pattern) {
    const re = new RegExp(pattern, 'y')
    re.lastIndex = this.at
    const m = re.exec(this.text)
    if (m) this.at = re.lastIndex
    return m
  }
  must(pattern) {
    const m = this.take(pattern)
    need(m, 'cannot read "' + this.text.slice(0, 60) + '"')
    return m
  }
  quote() { return JSON.parse(this.must('"(?:[^"\\\\]|\\\\.)*"')[0]) }
  end() { this.must('$') }
}
