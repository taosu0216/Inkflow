import { Dialog } from '../blocks'

/** Choosing files by hand. Pasting and dropping end up in the same place. */
export function FileDialog({ accept, insert, close }: { accept?: string; insert: (files: File[]) => void; close: () => void }) {
  const pictures = accept?.startsWith('image/')
  return <Dialog label={pictures ? '插入图片' : '插入文件'} close={close}>
    <label className="ink-file">{pictures ? '选择图片' : '选择文件'}，可以一次选多个，每个最大 25 MiB
      <input type="file" autoFocus multiple accept={accept} onChange={event => {
        const files = [...event.target.files ?? []]
        if (files.length) { insert(files); close() }
      }} /></label>
    <footer><button type="button" onClick={close}>取消</button></footer>
  </Dialog>
}
