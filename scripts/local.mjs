import { randomBytes } from 'node:crypto'
import { appendFileSync,existsSync,readFileSync,writeFileSync } from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export function createLocalKeys(path) {
  const values={
    ROOM_CREATE_KEY:randomBytes(32).toString('base64url'),
    CONNECTOR_CIPHER:randomBytes(32).toString('base64'),
    BETTER_AUTH_SECRET:randomBytes(32).toString('base64url'),
  }
  writeFileSync(path,Object.entries(values).map(([key,value])=>key+'='+value+'\n').join(''),{
    mode:0o600,flag:'wx',
  })
  return values
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
  if(!existsSync('.dev.vars')) {
    createLocalKeys('.dev.vars')
    console.log('本机开发密钥已保存。请不要把 .dev.vars 加入版本库。')
  } else if(!/^BETTER_AUTH_SECRET=/m.test(readFileSync('.dev.vars','utf8'))) {
    appendFileSync('.dev.vars','\nBETTER_AUTH_SECRET='+randomBytes(32).toString('base64url')+'\n')
    console.log('已在 .dev.vars 里补上登录用的 BETTER_AUTH_SECRET。')
  }
}
