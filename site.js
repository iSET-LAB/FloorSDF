const one = s => document.querySelector(s)
const all = s => [...document.querySelectorAll(s)]
const scenes = [3301, 3473, 3498, 3461, 3487]
const viewer = one('#viewer')
const range = one('.compare input')
let current = 0
let layer = 'sdf'
const descriptions = {
  density: 'Brighter pixels mark areas with more scan points in the top-down projection. The density is contrast-enhanced for display.',
  sdf: 'Warm colors indicate room interiors. Cool colors indicate background. The field is truncated at ±32 pixels.',
  reference: 'Compare annotated and predicted corners. Matching colors help identify corresponding rooms.'
}

function updateComparison() {
  const scene = scenes[current]
  one('.before').src = 'assets/' + layer + '-' + scene + (layer === 'reference' ? '.svg' : '.png')
  one('.before').alt = one('[data-view="' + layer + '"]').textContent
  one('.after').src = 'assets/prediction-' + scene + '.svg'
  one('#explain').textContent = descriptions[layer]
  all('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === layer))
}
function showScene(index) {
  current = (index + scenes.length) % scenes.length
  const id = scenes[current]
  all('.scene').forEach(el => el.textContent = 'Structured3D · Scene ' + id)
  all('[data-src]').forEach(el => el.src = 'assets/' + el.dataset.src + '-' + id + '.webp')
  all('[data-index]').forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.index) === current))
  if (viewer.open) updateComparison()
  if (surface.open) updateSurface()
}
all('.dots').forEach(row => scenes.forEach((id, i) => {
  const dot = document.createElement('button')
  dot.dataset.index = i
  dot.setAttribute('aria-label', 'Show scene ' + id)
  dot.onclick = () => showScene(i)
  row.append(dot)
}))
all('[data-step]').forEach(b => b.onclick = () => showScene(current + Number(b.dataset.step)))
function split() {
  one('.compare').style.setProperty('--cut', range.value + '%')
  range.setAttribute('aria-valuetext', range.value + '% left layer')
}
range.oninput = split
function changeLayer(name) {
  layer = name
  range.value = '50'
  split()
  updateComparison()
}
all('[data-view]').forEach(b => b.onclick = () => changeLayer(b.dataset.view))
all('[data-layer]').forEach(b => b.onclick = () => {
  changeLayer(b.dataset.layer)
  viewer.showModal()
  range.focus({preventScroll:true})
})
all('[data-open]').forEach(b => b.onclick = () => document.getElementById(b.dataset.open).showModal())
const zoom = one('#zoom')
const zoomImg = zoom.querySelector('img')
all('[data-zoom]').forEach(b => b.onclick = () => {
  const source = b.querySelector('img')
  zoomImg.classList.remove('large')
  zoomImg.src = source.src
  zoomImg.alt = source.alt
  zoom.showModal()
  zoom.scrollTo(0, 0)
})
zoomImg.onclick = () => zoomImg.classList.toggle('large')
all('dialog').forEach(d => d.addEventListener('click', e => {
  const rect = d.getBoundingClientRect()
  if (e.target === d && (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)) d.close()
}))

const benchmarks = {
  structured3d: {
    label: 'Structured3D', split: '241 test scenes · Multi-room floorplans', room: 'Room F1',
    scores: [
      ['HEAT',95.4,82.5,78.3],['RoomFormer',97.3,87.2,81.3],['SLIBO-Net',98.4,85.4,84.4],
      ['PolyRoom',98.3,90.2,85.2],['FRI-Net',99.1,87.8,86.9],['PolyGraph',96.7,88.3,85.4],
      ['CAGE',99.1,91.7,89.3],['FloorSDF',98.6,91.0,90.2]
    ]
  },
  scenecad: {
    label: 'SceneCAD', split: '127 validation scans · Single-room floorplans', room: 'Room IoU',
    scores: [
      ['Floor-SP',91.6,87.6,73.1],['HEAT',84.9,83.2,70.4],['RoomFormer',91.7,88.8,75.8],
      ['FRI-Net',92.3,89.2,75.9],['PolyRoom',92.8,91.2,78.0],['CAGE',93.7,90.6,79.2],
      ['FloorSDF',93.7,91.6,79.8]
    ]
  }
}
function results(key) {
  const data = benchmarks[key]
  one('#room').textContent = data.room
  one('#split').textContent = data.split
  one('tbody').replaceChildren()
  data.scores.forEach(values => {
    const row = one('tbody').insertRow()
    values.forEach((v, i) => row.insertCell().textContent = i ? v.toFixed(1) : v)
  })
  one('.examples img').src = 'assets/' + key + '_comparison.png'
  one('.examples img').alt = data.label + ' predictions across methods and ground truth'
  all('[data-dataset]').forEach(b => b.setAttribute('aria-pressed', b.dataset.dataset === key))
}
all('[data-dataset]').forEach(b => b.onclick = () => results(b.dataset.dataset))
results('structured3d')
one('#copy').onclick = async () => {
  const label = one('#copy span')
  try {
    await navigator.clipboard.writeText(one('#bibtex').textContent)
    label.textContent = 'Copied!'
  } catch {
    const selection = window.getSelection()
    selection.selectAllChildren(one('#bibtex'))
    label.textContent = document.execCommand('copy') ? 'Copied!' : 'Select and copy'
  }
  setTimeout(() => label.textContent = 'Copy BibTeX', 2200)
}

// Render the sampled field back to front, with the interior (negative SDF) raised.
const surface = one('#surface')
const canvas = one('#terrain')
const ctx = canvas.getContext('2d')
const height = one('#height')
let azimuth, tilt, field, frame, drag
const ramp = [[0,41,73,189],[62,77,137,233],[105,166,210,255],
  [127,255,243,212],[158,255,171,96],[210,236,74,45],[255,184,35,33]]
const palette = Array.from({length:256}, (_,v) => {
  const j = Math.max(1,ramp.findIndex(c => c[0] >= v))
  const lo = ramp[j-1], hi = ramp[j]
  return [1,2,3].map(n => lo[n]+(hi[n]-lo[n])*(v-lo[0])/(hi[0]-lo[0]))
})
function drawSurface() {
  frame = null
  const cos = Math.cos(azimuth), sin = Math.sin(azimuth)
  const scale = Math.min(3.58, 400/(166*Math.sin(tilt)+Number(height.value)*Math.cos(tilt)*.6))
  const depth = Math.sin(tilt)
  const factor = Number(height.value) * Math.cos(tilt) / 255
  const image = ctx.createImageData(canvas.width,canvas.height)
  const pixels = image.data
  // Each screen column is a slice through the rotated field. Draw its vertical
  // spans from the front toward the back, skipping any already hidden samples.
  const du = drag ? 0.78 : 0.35
  const stride = drag ? 2 : 1
  for (let px=0;px<canvas.width;px+=stride) {
    const u=(px-canvas.width/2)/scale
    const span=(l,c) => Math.abs(c)<1e-6 ? (Math.abs(l)<=117?[-200,200]:[1,0]) :
      [-l/c-117/Math.abs(c),-l/c+117/Math.abs(c)]
    const sx=span(u*cos,sin), sy=span(-u*sin,cos)
    const near=Math.min(sx[1],sy[1]), far=Math.max(sx[0],sy[0])
    let stop=canvas.height, first=true
    for(let t=near;t>=far;t-=du) {
      const x=128+u*cos+t*sin, y=128-u*sin+t*cos
      const a=x|0,b=y|0, i=b*256+a, dx=x-a,dy=y-b
      const z=(1-dy)*((1-dx)*field[i]+dx*field[i+1])+dy*((1-dx)*field[i+256]+dx*field[i+257])
      const base=canvas.height/2+scale*(t*depth+factor*108)
      const top=Math.max(0,Math.round(base-scale*factor*z))
      if (first) {
        stop=Math.min(canvas.height,top+15)
        first=false
      }
      if (top>=stop) continue
      const rgb=palette[Math.round(z)]
      const f=(field[i+1]-field[i-1])*cos-(field[i+256]-field[i-256])*sin
      const shade=Math.min(1.23,Math.max(.74,1+factor*f*.125))
      for(let j=top;j<stop;j++){
        let k=(canvas.width*j+px)*4
        const light=(stop-top>9&&j>top+1)?.7:shade
        pixels[k]=rgb[0]*light
        pixels[k+1]=rgb[1]*light
        pixels[k+2]=rgb[2]*light
        pixels[k+3]=255
        if(stride===2) {
          pixels[k+4]=pixels[k]; pixels[k+5]=pixels[k+1]
          pixels[k+6]=pixels[k+2]; pixels[k+7]=255
        }
      }
      stop=top
    }
  }
  ctx.putImageData(image,0,0)
}
function redraw() {
  if(!frame) frame=requestAnimationFrame(drawSurface)
}
function updateSurface() {
  field = Uint8Array.from(atob(heights[scenes[current]]), c => c.charCodeAt(0))
  redraw()
}
function resetOrbit() {
  azimuth=.56
  tilt=.62
  height.value='72'
  redraw()
}
function orbit(x,y) {
  azimuth+=x
  tilt=Math.min(1.5, Math.max(.14,tilt+y))
  redraw()
}
one('#reset').onclick = resetOrbit
one('#open-3d').onclick = () => {
  resetOrbit()
  updateSurface()
  surface.showModal()
}
height.oninput=redraw
canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId)
  drag=e
}
canvas.onpointermove=e=>{
  if (!drag) return
  orbit((e.clientX-drag.clientX)*.011,(e.clientY-drag.clientY)*.009)
  drag=e
}
canvas.onlostpointercapture=()=>{drag=null;redraw()}
canvas.onkeydown=e=>{
  const d={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowDown:[0,.08],ArrowUp:[0,-.08]}[e.key]
  if(d){e.preventDefault();orbit(...d)}
}
showScene(0)
