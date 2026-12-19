import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const baseURL=process.env.ROOM_TEST_URL||'http://127.0.0.1:8787'
const browserName=process.env.INKFLOW_ENGINE==='webkit'?'webkit':'chromium'
const remote=baseURL.startsWith('https://')
const channel=process.env.INKFLOW_BROWSER|| (existsSync('/Applications/Google Chrome.app')?'chrome':undefined)
export default defineConfig({
  testDir:'e2e', timeout:remote?180000:75000, expect:{timeout:remote?30000:12000}, workers:3,
  reporter:'list', use:{baseURL,browserName,channel:browserName==='chromium'?channel:undefined,
    viewport:{width:1440,height:960},locale:'zh-CN',trace:'off'},
  webServer: process.env.ROOM_TEST_URL ? undefined : {
    command:'npm run dev',url:baseURL+'/api/health',timeout:90000,reuseExistingServer:true,
  },
})
