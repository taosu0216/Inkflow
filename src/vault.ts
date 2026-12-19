import { encode } from './http'
const text=new TextEncoder()
const decode=(value:string)=>Uint8Array.from(atob(value),ch=>ch.charCodeAt(0))
export async function vault(secret:string) {
  const raw=decode(secret.replaceAll('-','+').replaceAll('_','/'))
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
  return {
    async lock(id:string,value:unknown) {
      const iv=crypto.getRandomValues(new Uint8Array(12))
      const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:text.encode(id)},key,text.encode(JSON.stringify(value)))
      return encode(iv)+'.'+encode(new Uint8Array(bytes))
    },
    async open<T>(id:string,record:string):Promise<T> {
      const [iv,ciphertext]=record.split('.')
      const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData:text.encode(id)},key,decode(ciphertext))
      return JSON.parse(new TextDecoder().decode(raw))
    },
  }
}
