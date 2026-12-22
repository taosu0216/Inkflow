import type { Attachment } from '../../../src/review'

export function FileView({ file }: { file: Attachment }) {
  return <p>{file.name}</p>
}
