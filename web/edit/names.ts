import type { Detail } from './reports'

const names: Record<string, string> = {
  a: '链接', button: '按钮', p: '文字', span: '文字', strong: '文字', em: '文字', b: '文字', i: '文字', small: '文字', label: '标签',
  li: '列表项', ul: '列表', ol: '列表', img: '图片', picture: '图片', svg: '图标', video: '视频', canvas: '画布', iframe: '内嵌页面',
  section: '分区', header: '页头', footer: '页脚', nav: '导航', main: '主体', article: '文章', aside: '侧栏', figure: '图文', figcaption: '图注',
  input: '输入框', textarea: '输入框', select: '选择框', form: '表单', table: '表格', tr: '表格行', td: '单元格', th: '单元格',
  blockquote: '引用', pre: '代码', code: '代码', hr: '分隔线', summary: '折叠标题', details: '折叠块',
}

/** What a person would call the element. */
export function nameOf({ tag, kids, plain, style }: Detail) {
  if (/^h[1-6]$/.test(tag)) return '标题'
  if (names[tag] && !(tag === 'span' && kids)) return names[tag]
  if (style.display?.includes('grid')) return '网格'
  if (style.display?.includes('flex')) return style['flex-direction']?.startsWith('column') ? '竖排' : '横排'
  return plain && !kids ? '文字' : '区块'
}
