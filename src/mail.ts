import { development, type AuthSettings } from './auth'

export type Letter = { to: string; subject: string; lines: string[]; link?: { label: string; url: string } }
export type Mailer = (letter: Letter) => Promise<void>

const escape = (text: string) => text.replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';')
const plain = ({ lines, link }: Letter) => [...lines, ...(link ? [link.label + '：' + link.url] : []), '', 'inkFlow'].join('\n')
// No pictures and no tracking: the letter is only its words.
const html = ({ lines, link }: Letter) => '<!doctype html><html lang="zh-CN"><body style="margin:0;padding:24px;font:15px/1.7 -apple-system,\'PingFang SC\',sans-serif;color:#1a1b1e">' +
  lines.map(line => '<p style="margin:0 0 12px">' + escape(line) + '</p>').join('') +
  (link ? '<p style="margin:0 0 12px"><a href="' + escape(link.url) + '">' + escape(link.label) + '</a></p>' : '') +
  '<p style="margin:24px 0 0;color:#6d7076">inkFlow</p></body></html>'

/** Resend's HTTP interface. Another provider only has to replace this function. */
function resend({ key, from }: NonNullable<AuthSettings['mail']>): Mailer {
  return async letter => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [letter.to], subject: letter.subject, text: plain(letter), html: html(letter) }),
      signal: AbortSignal.timeout(10000),
    })
    // The provider's answer can quote the address, so only the status goes on.
    if (!response.ok) throw new Error('Mail was not accepted: ' + response.status)
    await response.body?.cancel()
  }
}

/** Undefined when nothing can be delivered. The pages then offer no way that depends on a letter. */
export function mailerFor(settings: AuthSettings, request: Request): Mailer | undefined {
  if (settings.mail) return resend(settings.mail)
  // Not a fault: error is the one level a development server shows however its log level is set.
  if (development(settings, request)) return async letter => { console.error('[本机邮件，未发出] 收件人 ' + letter.to + '\n' + letter.subject + '\n' + plain(letter)) }
}

export async function deliver(mailer: Mailer, letter: Letter) {
  try {
    await mailer(letter)
    return true
  } catch (error) {
    console.error('Mail delivery failed', (error as Error).message)
    return false
  }
}

export const letters = {
  code: (to: string, code: string, purpose: string): Letter => ({
    to, subject: 'inkFlow 验证码 ' + code,
    lines: ['你的验证码是 ' + code + '，用来' + purpose + '。', '10 分钟内有效，请不要转给别人。', '如果不是你本人操作，忽略这封信即可。'],
  }),
  emailChanged: (to: string, next: string, forOld: boolean): Letter => ({
    to, subject: 'inkFlow 登录邮箱已更换',
    lines: forOld ? ['你的 inkFlow 账户现在改用 ' + next + ' 登录，这个邮箱不能再登录它。', '如果不是你本人操作，请尽快联系网站管理员。']
      : ['这个邮箱现在是你的 inkFlow 登录邮箱。'],
  }),
  invitation: (to: string, inviter: string, space: string, role: string, url: string): Letter => ({
    to, subject: inviter + ' 邀请你加入 inkFlow 空间「' + space + '」',
    lines: [inviter + ' 邀请你加入空间「' + space + '」，权限是' + role + '。', '请用 ' + to + ' 登录后接受。邀请 7 天内有效。', '如果你不认识对方，忽略这封信即可。'],
    link: { label: '查看邀请', url },
  }),
}
