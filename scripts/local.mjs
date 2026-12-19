import { randomBytes } from 'node:crypto'
import { existsSync,writeFileSync } from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export function createLocalKeys(path) {
  const values={
    ROOM_CREATE_KEY:randomBytes(32).toString('base64url'),
    CONNECTOR_CIPHER:randomBytes(32).toString('base64'),
  }
  writeFileSync(path,Object.entries(values).map(([key,value])=>key+'='+value+'\n').join(''),{
    mode:0o600,flag:'wx',
  })
  return values
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])&&!existsSync('.dev.vars')) {
  createLocalKeys('.dev.vars')
  console.log('本机开发密钥已保存。请不要把 .dev.vars 加入版本库。')
}
