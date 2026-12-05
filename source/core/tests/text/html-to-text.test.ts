import { describe, expect, it } from 'vitest'
import { htmlToLangParagraphs, htmlToParagraphs } from '../../src/text/html-to-text.js'

/** Research R5: one extraction on both hosts — visible text only, with the declared language of each span. */
describe('htmlToLangParagraphs', () => {
  it('gives a paragraph the language of its element over the body language', () => {
    const html = '<html><body xml:lang="vi"><p>Xin chào</p><p lang="en">Hello <b>there</b></p></body></html>'
    const paragraphs = htmlToLangParagraphs(html)
    expect(paragraphs.map((p) => p.text)).toEqual(['Xin chào', 'Hello there'])
    expect(paragraphs[0]!.langs).toEqual([{ start: 0, end: 'Xin chào'.length, lang: 'vi' }])
    expect(paragraphs[1]!.langs).toEqual([{ start: 0, end: 'Hello there'.length, lang: 'en' }])
  })

  it('keeps a language span inside a paragraph', () => {
    const [p] = htmlToLangParagraphs('<body><p lang="vi">Chữ <span lang="zh">学生</span> đây</p></body>')
    expect(p!.text).toBe('Chữ 学生 đây')
    expect(p!.langs).toEqual([
      { start: 0, end: 4, lang: 'vi' },
      { start: 4, end: 6, lang: 'zh' },
      { start: 6, end: 10, lang: 'vi' },
    ])
  })

  it('uses the book language where nothing is declared', () => {
    const [p] = htmlToLangParagraphs('<body><p>Hello</p></body>', 'en-GB')
    expect(p!.langs).toEqual([{ start: 0, end: 5, lang: 'en-GB' }])
  })

  it('drops hidden content', () => {
    const html =
      '<body><p>a <span hidden>x</span><span style="display:none">y</span><span style="color:red; visibility: hidden">z</span>b</p></body>'
    expect(htmlToLangParagraphs(html).map((p) => p.text)).toEqual(['a b'])
  })

  it('drops ruby annotations', () => {
    expect(htmlToLangParagraphs('<body><p><ruby>漢<rp>(</rp><rt>かん</rt><rp>)</rp></ruby>字</p></body>').map((p) => p.text)).toEqual(['漢字'])
  })

  it('never emits attribute text', () => {
    const text = htmlToLangParagraphs('<body><p title="y">a <img alt="x" src="i.png"/> b</p></body>').map((p) => p.text)
    expect(text).toEqual(['a b'])
  })

  it('decodes entities', () => {
    expect(htmlToLangParagraphs('<body><p>a &amp; b &#8212; c&nbsp;d</p></body>').map((p) => p.text)).toEqual(['a & b — c d'])
  })

  it('keeps htmlToParagraphs as the text of the same paragraphs', () => {
    const html = '<body><p>One</p><div>Two <br/> lines</div></body>'
    expect(htmlToParagraphs(html)).toEqual(['One', 'Two lines'])
  })
})
