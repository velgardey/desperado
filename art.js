// Each character is one pixel. The renderer adds the outer ink line.
const foot = [
  '    hbbbbbbbbbs   ',
  '   hhbbbbbbbbbas  ',
  '   sssssssssssss  ',
  '  hhhhhbbbbbbbbaa ',
  '  bbbbbbbbbbbaaas ',
]
const pieces = {
  p: [
    '       hhhb       ',
    '      hhbbba      ',
    '     hhbbbbas     ',
    '     hbbbbbas     ',
    '     bbbbbaas     ',
    '      bbaaas      ',
    '       ssss       ',
    '      hhbbas      ',
    '     ssssssss     ',
    '      hbbbas      ',
    '     hhbbbbas     ',
    '     hbbbbbas     ',
    '    hhbbbbbaas    ',
    '    ssssssssss    ',
    '   hhhbbbbbbaas   ',
    '   bbbbbbbaaaas   ',
  ],
  r: [
    '  hhhb hhhb hhhb  ',
    '  hbba hbba hbba  ',
    '  hbbbbbbbbbbbaa  ',
    '  bbbbbbbbbbbaaa  ',
    '   assssssssssa   ',
    '    hhhhhbbbaa    ',
    '    ssssssssss    ',
    '     hhbbbaas     ',
    '     hhbbbaas     ',
    '     hbb.baas     ',
    '     hbb.baas     ',
    '     hbbbbaas     ',
    '    hhbbbbbaas    ',
    '    ssssssssss    ', ...foot
  ],
  n: [
    '       h    b     ',
    '      hhb  bb     ',
    '      hhhbbbaas   ',
    '     hhbbbbbassa  ',
    '    hhbbbbbaasssa ',
    '    hb..bbaaasass ',
    '   hbbbbbbbaasssa ',
    '  hhbbbbbbbaasass ',
    ' hbbbbba.bbbaasss ',
    ' hb.bba..hbbaasas ',
    ' bbbas..hhbbbaass ',
    '  sa...hhbbbbbaas ',
    '      hhbbbbbbaas ',
    '     hhbbbbbbaas  ',
    '     hbbbbbaaas   ',
    '    ssssssssss    ', ...foot
  ],
  b: [
    '        hb        ',
    '        ba        ',
    '        ss        ',
    '       hhbb       ',
    '      hhbbba      ',
    '     hhbbb.sa     ',
    '     hbbb.sas     ',
    '    hhbb.sbbaa    ',
    '    hbbbbbbbas    ',
    '     bbbbbbaa     ',
    '      ssssss      ',
    '    hhhhhbbbaa    ',
    '     ssssssss     ',
    '      hbbbas      ',
    '     hhbbbbas     ',
    '    hhbbbbbaas    ',
    '    ssssssssss    ', ...foot
  ],
  q: [
    '        hb        ',
    '   hb   ba   hb   ',
    '   ba   hb   ba   ',
    'hb bb  hhba  bb hb',
    'ba hbb hbbb bba ba',
    ' b hbbbbbbbbbaa b ',
    ' hbbbbbbbbbbbaaaa ',
    '  hbbbsbbbsbbaas  ',
    '  hbbbsbbbsbbaas  ',
    '   bbbbbbbbaaaa   ',
    '    ssssssssss    ',
    '    hhhhhbbbaa    ',
    '     ssssssss     ',
    '      hbbbas      ',
    '     hhbbbbas     ',
    '    hhbbbbbaas    ',
    '    ssssssssss    ', ...foot
  ],
  k: [
    '        hb        ',
    '      hhhbba      ',
    '        ba        ',
    '        ss        ',
    '   hhhb hb hhhb   ',
    '  hhbbbaabbbbbba  ',
    ' hbbaabbbbbbaabba ',
    ' hbbaaahbbaaaabas ',
    '  hbbbahbbaaaaas  ',
    '   hbbahbbbaaas   ',
    '    ssssssssss    ',
    '    hhhhhbbbaa    ',
    '     ssssssss     ',
    '      hbbbas      ',
    '     hhbbbbas     ',
    '    hhbbbbbaas    ',
    '    ssssssssss    ', ...foot
  ],
}
const helm = [
  '             gggggggg   ',
  '           ggyyyyyyygg  ',
  '          gyyrroorrooyg ',
  '         gyrooo   orroy ',
  '         goo        oro ',
  '       ggyyygg       oo ',
  '      hhhhhbbbaa        ',
  '     hhhbbbbbbbaa       ',
  '    hhbbbbbbbbbaas      ',
  '    hbbbhhbbbbaaas      ',
  '   gggggyyyyyggggaa     ',
  '   yoooygoooyoooosaa    ',
  '   ..............sas    ',
  '   ..cccc..cccc..sas    ',
  '   ...ccc..ccc...sas    ',
  '   .b..........b.sas    ',
  '   hbba......abbaaass   ',
  '   hbbba....abbbaaaas   ',
  '    hbbaa..abbbaaass    ',
  '     bbbaggbbbaass      ',
  '   ss.aaayyaaaas..ss    ',
  ' hhbbas.sggss..shhbbaa  ',
  'hhbbbbas.oo...shhbbbbba ',
  'hbbbbbbas.gg.shbbbbbbaas',
]
const colors = {
  w:{h:'#fffef2', b:'#fff1cb', a:'#dfb387', s:'#ac7159', g:'#ffed81', y:'#fdb334', o:'#993926', r:'#fb4334', c:'#59eeff'},
  b:{h:'#9289bc', b:'#544d7d', a:'#383255', s:'#251f40', g:'#eca3ff', y:'#b657fe', o:'#591b94', r:'#732be0', c:'#ff5cce'}
}
function draw(rows, palette, size) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  for (const edge of [true,false]) {
    rows.forEach((row, i) => [...row].forEach((key, j) => {
      if (key === ' ') return
      const x = j + (size - row.length)/2
      const y = i + Math.floor((size - rows.length) / 2)
      ctx.fillStyle = edge || key === '.' ? '#130e24' : palette[key]
      if (edge) {
        ctx.fillRect(x-1,y,3,1)
        ctx.fillRect(x,y-1,1,3)
      } else ctx.fillRect(x,y,1,1)
    }))
  }
  return canvas.toDataURL()
}
export const sprites = {}
for (const side of ['w','b']) {
  for (const [type,rows] of Object.entries(pieces)) {
    sprites[side+type] = draw(rows,colors[side],26)
  }
  sprites[side] = draw(helm,colors[side],24)
}

const paths = {
  bolt:'M9 0h8l-5 8h6L5 20l3-9H2z',
  play:'M4 2h3v2h3v2h3v2h3v4h-3v2h-3v2H7v2H4z',
  sound:'M1 7h4V5h2V3h3v14H7v-2H5v-2H1zM12 6h2v8h-2zM15 3h2v3h-2zM17 6h2v8h-2zM15 14h2v3h-2z',
  mute:'M1 7h4V5h2V3h3v14H7v-2H5v-2H1zM12 7h2v2h-2zM16 7h2v2h-2zM14 9h2v2h-2zM12 11h2v2h-2zM16 11h2v2h-2z',
  book:'M0 3h8v1h4V3h8v14h-8v1H8v-1H0zM2 5v10h5v1h2V6H7V5zM18 5h-5v1h-2v10h2v-1h5z',
  flip:'M1 5h12V1h2v2h2v2h2v2h-2v2h-2v2h-2V8H1zM19 15H7v4H5v-2H3v-2H1v-2h2v-2h2V9h2v3h12z',
  clock:'M3 1h14v2h-1v4h-2v2h-2v2h2v2h2v4h1v2H3v-2h1v-4h2v-2h2V9H6V7H4V3H3zM6 3v3h8V3zM6 17h8v-3h-2v-1H8v1H6z',
  pause:'M4 3h4v14H4zM12 3h4v14h-4z',
  close:'M3 3h3v2h2v2h4V5h2V3h3v3h-2v2h-2v4h2v2h2v3h-3v-2h-2v-2H8v2H6v2H3v-3h2v-2h2V8H5V6H3z',
  moon:'M8 1h5v2h-3v2H8v6h2v2h2v1h5v-2h2v3h-2v2h-3v2H7v-2H4v-2H2v-3H1V7h2V4h2V2h3z',
  ghost:'M6 1h8v2h2v2h2v14h-3v-3h-3v2H8v-2H5v3H2V5h2V3h2zM5 7v4h3V7zM12 7v4h3V7z',
  zone:'M1 1h8v8H1zM11 1h8v8h-8zM1 11h8v8H1zM11 11h8v8h-8z',
}
export const icon = id => `<svg aria-hidden="true" class="icon ${id}" viewBox="0 0 20 20"><path fill="currentColor" fill-rule="evenodd" d="${paths[id]}"/></svg>`

const glyphs = {
  pencil:'M1 14h2v-2h2v-2h2V8h2V6h2V4h2V2h2V1h2v2h2v3h-2v2h-2v2h-2v2h-2v2H9v2H7v2H1zM3 14v2h3v-2zM12 5l3 3 1-1-3-3z',
  playroom:'M2 5h2V3h12v2h2v3h1v9h-4v-2h-2v-2H7v2H5v2H1V8h1zM5 6v2H3v2h2v2h2v-2h2V8H7V6zM12 9v2h2V9zM15 6v2h2V6z',
  friends:'M5 2h5v2h1v4h-1v2H5V8H4V4h1zM3 11h9v2h2v5H1v-5h2zM13 4h3v1h1v4h-1v1h-3zM14 11h3v1h2v5h-3v-4h-2z',
  history:'M7 1h7v1h2v2h2v2h1v8h-1v2h-2v2h-2v1H6v-1H4v-2H2v-3h2v2h2v1h2v1h5v-1h2v-2h2V7h-1V5h-2V4h-2V3H8v1H6v2H4v1h3v2H0V2h2v3h1V4h1V2h3zM9 5h2v5h3v2H9z',
  user:'M7 1h6v2h1v5h-1v2H7V8H6V3h1zM5 12h10v1h2v2h1v4H2v-4h1v-2h2z',
  plus:'M8 2h4v6h6v4h-6v6H8v-6H2V8h6z',
  join:'M10 1h9v18h-9v-2h6V3h-6zM0 9h8V5h2v2h2v2h2v2h-2v2h-2v2H8v-4H0z',
  right:'M6 2h3v2h2v2h2v2h2v4h-2v2h-2v2H9v2H6v-4h2v-2h2V8H8V6H6z',
  trophy:'M4 1h12v2h4v6h-2v2h-4v2h-2v3h4v3H4v-3h4v-3H6v-2H2V9H0V3h4zM2 5v3h2V5zM16 5v3h2V5z',
  home:'M9 1h2v2h2v2h2v2h2v2h2v2h-3v8h-5v-6H9v6H4v-8H1V9h2V7h2V5h2V3h2z',
  swords:'M1 1h4v2h2v2h2v2h2V5h2V3h2V1h4v4h-2v2h-2v2h-2v2h2v1h2v2h-1v1h2v1h1v3h-3v-2h-2v-1h-1v2h-2v-3h1v-2h-2v-1H9v1H7v2h2v3H7v-2H5v1H4v2H1v-3h1v-1h2v-1H3v-2h2v-1h2V9H5V7H3V5H1z',
}
Object.assign(paths,glyphs)
