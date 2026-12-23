/**
 * The shore at night. Each rental is a house; a lit window means someone there needs something.
 * Reflections on the water carry the voices: the caller's under their house, Night Desk's under the moon.
 */
const FRAGMENT = `
precision highp float;
uniform vec2 R; uniform float T, K, S, D, Z, ML; uniform vec3 M; uniform vec4 H[9];
const vec3 BG = vec3(.024,.043,.055);
float h1(float n){ return fract(sin(n*127.1)*43758.5453); }
float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float box(vec2 p, vec2 b){ vec2 q=abs(p)-b; return length(max(q,0.))+min(max(q.x,q.y),0.); }
// A state of 10 or more is a lantern with no house around it.
vec3 lamp(float s){ s=mod(s,10.); return mix(vec3(1.,.77,.40), vec3(1.,.27,.13), step(1.5,s)); }

vec3 sky(float up){ // 0 at the horizon, 1 at the top
  vec3 night=mix(vec3(.052,.118,.135), BG, pow(clamp(up,0.,1.),.55));
  vec3 day=mix(vec3(1.,.70,.42), vec3(.22,.42,.42), smoothstep(0.,.26,up));
  day=mix(day, vec3(.07,.19,.22), smoothstep(.22,.62,up));
  day=mix(day, BG, smoothstep(.55,1.,up));
  return mix(night, day, D);
}

// One light's broken reflection. Rows bunch up near the horizon, as they do on real water.
float glitter(float x, float d, float lx, float w, float lev, float seed, float len){
  float a=S*.15, n=8.5, r=log(1.+d/a)*n, v=0.;
  for(float o=-1.; o<=1.; o++){
    float i=floor(r)+o; if(i<0.) continue;
    float e=exp((i+.5)/n), dc=a*(e-1.), th=a*e/n;
    float wave=lev*(.45+.55*sin(T*10.-i*.85+seed*9.));
    float fade=exp(-dc/(len*(1.+.55*lev)));
    for(float k=0.; k<2.; k++){
      float n1=noise(vec2(i*3.7+k*17.3+seed*50., T*.7)), n2=noise(vec2(i*5.1+k*9.7+seed*31., T*.45+40.));
      float hw=(w+dc*.13)*(.12+.88*n1)*(.42+1.25*max(wave,0.));
      float cx=lx+(n2-.5)*(w*.5+dc*.22)*(1.+k*1.1);
      float sd=box(vec2(x-cx,d-dc), vec2(hw,min(th*.13,2.6)))-min(th*.09,1.6);
      v=max(v, smoothstep(.7,-.7,sd)*fade*(.45+.55*n1)*(k<.5?1.:.6));
    }
  }
  return v;
}

void main(){
  vec2 p=vec2(gl_FragCoord.x, R.y*K-gl_FragCoord.y)/K;
  float up=Z-p.y, d=-up;
  vec3 c;
  if(up>0.){
    float u=up/Z; c=sky(u);
    // stars
    vec2 g=p/17., id=floor(g); float s=h2(id);
    if(s>.90){ vec2 o=vec2(h2(id+7.),h2(id+13.))*.7+.15; float m=h2(id+3.);
      float tw=.7+.3*sin(T*(.6+m*1.6)+s*90.);
      c+=vec3(.80,.93,.95)*smoothstep(1.,.2,length((fract(g)-o)*17.)/(.55+m*.75))*tw*(.25+.75*m)*smoothstep(.04,.45,u)*(1.-D); }
    // moon
    vec2 q=(p-M.xy)/M.z; float l=length(q);
    c+=vec3(.55,.78,.82)*(.10+.16*ML)*exp(-max(l-1.,0.)*1.35)*(1.-D);
    if(l<1.1&&D<.99){ float z=sqrt(max(0.,1.-l*l));
      float lit=smoothstep(-.12,.35,dot(vec3(q.x,-q.y,z),normalize(vec3(.62,.30,.72))));
      float mare=smoothstep(.42,.68,noise(q*2.1+4.3))*.20+noise(q*7.)*.035;
      vec3 mc=mix(vec3(.045,.085,.10), vec3(.93,.97,.95)*(1.-mare), lit);
      c=mix(c, mc, smoothstep(.6,-.6,(l-1.)*M.z)*(1.-D)); }
    // far shore, then the dune the houses stand on
    float far=S*(.16+.34*noise(vec2(p.x/S*.35+3.,1.))+.06*noise(vec2(p.x/S*2.2,5.)));
    c=mix(c, mix(vec3(.030,.068,.080),vec3(.30,.36,.34),D), smoothstep(.7,-.7,up-far));
    float dark=1.; vec3 glow=vec3(0.);
    for(int i=0;i<8;i++){
      vec4 h=H[i]; if(h.x<-900.) continue;
      if(h.y>9.){ vec2 a=vec2(p.x-h.x, up-S*.30)/S;
        glow+=lamp(h.y)*h.z*exp(-length(a)*3.2)*(.22+.30*h.w);
        c=mix(c, lamp(h.y)*1.1+.08, smoothstep(.75/S,-.75/S,box(a,vec2(.035,.055))-.03)*h.z);
        continue; }
      float sd=h1(float(i)+2.), s=S*(.86+.34*sd), w=.52+.20*h1(float(i)+9.);
      vec2 a=vec2(p.x-h.x, up-S*.05)/s;
      glow+=lamp(h.y)*h.z*exp(-length((a-vec2(0.,.68))*vec2(.8,1.))*2.6)*(.16+.22*h.w);
      if(abs(a.x)>1.2||a.y>2.) continue;
      float b=box(a-vec2(0.,.66),vec2(w,.30)), roof;
      if(sd<.6) roof=max((abs(a.x)/(w+.12)*.52+a.y-1.44)*.86, .92-a.y);
      else roof=max((a.y-1.16-a.x*.30)*.95, max(.9-a.y, abs(a.x)-w-.08));
      float st=min(min(box(a-vec2(-w+.07,.18),vec2(.028,.2)),box(a-vec2(0.,.18),vec2(.028,.2))),box(a-vec2(w-.07,.18),vec2(.028,.2)));
      float deck=box(a-vec2(.10,.355),vec2(w+.17,.022));
      float hs=min(min(b,roof),min(st,deck));
      float aa=.75/s;
      c=mix(c, mix(vec3(.010,.020,.026),vec3(.055,.085,.092),D), smoothstep(aa,-aa,hs));
      float win=min(box(a-vec2(-w*.5,.68),vec2(.115,.135)), box(a-vec2(w*.38,.68),vec2(.20,.135)));
      float bar=min(abs(a.x+w*.5), min(abs(a.x-w*.38+.065),abs(a.x-w*.38-.065)))-.010;
      float wm=smoothstep(aa,-aa,win)*mix(1.,.45,smoothstep(aa,-aa,bar));
      vec3 off=mix(vec3(.022,.042,.050),vec3(.42,.36,.28),D);
      c=mix(c, mix(off, lamp(h.y)*(1.02+.35*h.w)+.05, h.z), wm);
    }
    c+=glow*(1.-.6*D);
    float dune=S*(.05+.09*noise(vec2(p.x/S*.6+20.,2.))+.02*noise(vec2(p.x/S*7.,8.)));
    c=mix(c, mix(vec3(.010,.020,.025),vec3(.05,.075,.08),D), smoothstep(.7,-.7,up-dune));
  } else {
    float depth=R.y-Z, u=d/depth;
    c=mix(vec3(.030,.074,.086), BG, smoothstep(0.,.75,u));
    c=mix(c, sky(u*.62)*mix(.72,.30,smoothstep(0.,.6,u)), D);
    float sheen=glitter(p.x, d, R.x*.5, R.x*.9, .0, 3.3, depth*.5);
    c+=mix(vec3(.018,.040,.045),vec3(.34,.20,.10),D)*sheen;
    float len=min(depth*.26, S*3.6), near=smoothstep(.46,.14,u)*.85+.15*smoothstep(.6,.4,u);
    float m=glitter(p.x,d,M.x,M.z*.9,ML,.37,len*1.25)*near;
    c+=vec3(.80,.95,.94)*m*(.55+.45*ML)*(1.-D);
    c+=vec3(.35,.60,.64)*exp(-abs(p.x-M.x)/(M.z+d*.25))*exp(-d/len)*(.10+.16*ML)*(1.-D);
    for(int i=0;i<8;i++){
      vec4 h=H[i]; if(h.x<-900.||h.z<.01) continue;
      vec3 lc=lamp(h.y)*h.z;
      c+=lc*glitter(p.x,d,h.x,S*.40,h.w,h1(float(i)+5.),len)*(.80+.5*h.w)*near;
      c+=lc*exp(-abs(p.x-h.x)/(S*.5+d*.25))*exp(-d/len)*(.10+.20*h.w);
    }
    c=mix(c, BG, smoothstep(.62,1.,u));
  }
  c+=(h2(gl_FragCoord.xy+fract(T))-.5)/255.;
  gl_FragColor=vec4(c,1.);
}`;

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const scenes = [];
/** Not a recording of anyone: just light that moves while somebody talks. */
const voiceAt = (t) => 0.35 + 0.65 * Math.abs(Math.sin(t * 6.1) * Math.sin(t * 2.3 + 1));
let paused = false;
/** Drops on a phone that can't keep up, so the water stays smooth. */
let quality = 1;

function build(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, 'attribute vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }'));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.bindAttribLocation(program, 0, 'a');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error('The night scene could not start.', gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = Object.fromEntries(['R', 'T', 'K', 'S', 'D', 'Z', 'ML', 'M', 'H'].map((n) => [n, gl.getUniformLocation(program, n)]));

  const set = JSON.parse(canvas.dataset.scene);
  const light = (h) => {
    const rest = { state: h.state || 1, on: h.state ? 1 : 0, target: h.level ?? 0 };
    return { ...h, ...rest, rest, glow: rest.on, level: 0 };
  };
  const scene = {
    canvas,
    seen: true,
    moon: { level: 0, target: set.moonLevel ?? 0 },
    houses: set.houses.slice(0, 8).map(light),
    lantern: { ...light({ x: set.lantern ?? -1, state: 0 }), state: 11 },
    draw(t, ease) {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      const k = quality * Math.min(devicePixelRatio || 1, 2, Math.sqrt(2_600_000 / (w * h)));
      const [pw, ph] = [Math.round(w * k), Math.round(h * k)];
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
        gl.viewport(0, 0, pw, ph);
      }
      const size = Math.min(w * 0.105, h * 0.1, 84);
      const toward = (now, goal, speed) => now + (goal - now) * Math.min(1, ease * speed);
      scene.moon.level = toward(scene.moon.level, scene.moon.target, 9);
      const lights = new Float32Array(36).fill(-1000);
      [...scene.houses, scene.lantern].forEach((house, i) => {
        house.glow = toward(house.glow, house.on, 5);
        house.level = toward(house.level, house.target, 9);
        lights.set([house.x * w, house.state, house.glow, house.level], i * 4);
      });
      gl.uniform2f(at.R, w, h);
      gl.uniform1f(at.T, t);
      gl.uniform1f(at.K, k);
      gl.uniform1f(at.S, size);
      gl.uniform1f(at.D, set.dawn ?? 0);
      gl.uniform1f(at.Z, Math.round(h * set.horizon));
      gl.uniform1f(at.ML, scene.moon.level);
      gl.uniform3f(at.M, set.moon[0] * w, set.moon[1] * h, size * 0.62);
      gl.uniform4fv(at.H, lights);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.classList.add('ready');
    },
  };
  return scene;
}

/** Plays the example call: words appear as they are "said", and the speaker's light moves the water. */
function player(list, scene) {
  const lines = [...list.children].map((li) => {
    const p = li.querySelector('p');
    const words = p.textContent.trim().split(/\s+/);
    p.replaceChildren(...words.flatMap((w) => [Object.assign(document.createElement('span'), { textContent: w }), ' ']));
    return { li, spans: [...p.children], who: li.dataset.who, lights: li.dataset.lights };
  });
  list.classList.add('playing');
  const RATE = 3.1;
  const REST = 1.5;
  const onCall = scene.houses.find((h) => h.onCall);
  let line = -1;
  let clock = 0;

  const start = (n) => {
    lines.forEach(({ li }, i) => li.classList.toggle('now', i === n));
    if (n === 0) scene.houses.forEach((h) => (h.on = 0));
    line = n;
    clock = 0;
    lines[n].spans.forEach((s) => s.classList.remove('said'));
    for (const part of (lines[n].lights ?? '').split(' ').filter(Boolean)) {
      const [house, state] = part.split(':').map(Number);
      if (state) scene.houses[house].state = state;
      scene.houses[house].on = state ? 1 : 0;
    }
  };
  start(0);
  const step = (dt) => {
    clock += dt;
    const { spans, who } = lines[line];
    const said = Math.floor(clock * RATE);
    spans.forEach((s, i) => s.classList.toggle('said', i <= said));
    const talking = said < spans.length;
    const voice = talking ? voiceAt(clock) : 0;
    scene.moon.target = who === 'desk' ? voice : 0;
    scene.houses[0].target = who === 'guest' ? voice : 0;
    onCall.target = who === 'dana' ? voice : 0;
    if (!talking && clock * RATE > spans.length + REST * RATE + (line === lines.length - 1 ? 8 : 0)) start((line + 1) % lines.length);
  };
  return { step, restart: () => start(0) };
}

/** Real calls. The server says who is on the phone; this lights their window for as long as they are. */
function follow(box, scene, changed) {
  const [label, status] = box.children;
  const now = { calls: [], voices: [], moon: false };

  const show = ({ calls, saved }, lost = false) => {
    const ended = now.calls.length > 0 && calls.length === 0;
    const words = calls.map((c) => c.text);
    if (ended) words.push(lost ? 'Lost touch with the call. Reconnecting.' : 'That call just ended.');
    if (words.join() !== now.calls.map((c) => c.text).join()) {
      status.replaceChildren(...words.map((text) => Object.assign(document.createElement('p'), { textContent: text })));
    }
    const loud = calls.find((c) => c.speaking);
    label.textContent = loud ? (loud.speaking === 'desk' ? 'Night Desk is talking' : 'The guest is talking') : calls.length ? 'Live now' : '\u00a0';
    label.dataset.who = loud ? (loud.speaking === 'guest' && loud.urgent ? 'urgent' : loud.speaking) : '';
    now.calls = calls;
    if (scene) {
      scene.houses.forEach((h) => Object.assign(h, h.rest));
      Object.assign(scene.lantern, { on: 0, target: 0 });
      now.voices = [];
      for (const call of calls) {
        const house = scene.houses.find((h) => call.rental !== null && h.rental === call.rental) ?? scene.lantern;
        Object.assign(house, { state: (house === scene.lantern ? 10 : 0) + (call.urgent && call.stage !== 'picked-up' ? 2 : 1), on: 1, target: 0 });
        if (call.speaking === 'guest') now.voices.push(house);
        const awake = scene.houses.find((h) => h.onCall);
        if (awake && (call.stage === 'picked-up' || call.stage === 'demo')) Object.assign(awake, { state: 1, on: 1, target: 0.2 });
      }
      now.moon = calls.some((c) => c.speaking === 'desk');
      scene.moon.target = 0;
    }
    if (calls.length) changed(true);
    else if (ended) changed(false);
    // A finished call may have left a note.
    if (calls.length === 0 && saved !== undefined && String(saved) !== box.dataset.saved) location.reload();
  };
  const source = new EventSource(box.dataset.live);
  source.onmessage = (event) => show(JSON.parse(event.data));
  // The phone was asleep or the server restarted. The call may still be going, so don't say it ended.
  source.onerror = () => now.calls.length && show({ calls: [] }, true);
  return (t) => {
    if (!scene || !now.calls.length) return;
    scene.moon.target = now.moon ? voiceAt(t) : 0;
    for (const house of now.voices) house.target = voiceAt(t);
  };
}

for (const canvas of document.querySelectorAll('canvas[data-scene]')) {
  const scene = build(canvas);
  if (scene) scenes.push(scene);
}
const list = document.querySelector('.call-lines');
const hero = scenes.find((s) => s.canvas.classList.contains('hero-scene'));
const example = !still && list && hero ? player(list, hero) : null;
// Without the moving scene, the whole example call is simply written out.
if (list && !example) list.closest('.hero').classList.add('static');

/** True while a real call has the page, and for a moment after it ends. */
let onAir = false;
let letGo;
const box = document.querySelector('[data-live]');
const drawStill = () => scenes.forEach((s) => s.draw(12, 1));
const live =
  box &&
  follow(box, scenes[0], (calling) => {
    clearTimeout(letGo);
    onAir = true;
    box.hidden = false;
    list?.closest('.hero').classList.add('on-air');
    if (still) requestAnimationFrame(drawStill);
    if (calling) return;
    letGo = setTimeout(() => {
      onAir = false;
      box.hidden = true;
      list?.closest('.hero').classList.remove('on-air');
      example?.restart();
    }, 6000);
  });

if (still) {
  const draw = drawStill;
  draw();
  addEventListener('resize', draw);
} else if (scenes.length) {
  const watch = new IntersectionObserver((entries) => {
    for (const e of entries) scenes.find((s) => s.canvas === e.target).seen = e.isIntersecting;
  });
  scenes.forEach((s) => watch.observe(s.canvas));
  let last = performance.now();
  let t = 20;
  let slow = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    if (now - last < 30) return;
    slow = now - last > 50 ? slow + 1 : Math.max(0, slow - 2);
    if (slow > 20 && quality > 0.5) {
      quality -= 0.2;
      slow = 0;
    }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!paused) t += dt;
    if (onAir) live(paused ? 0 : t);
    else if (example && !paused && hero.seen) example.step(dt);
    for (const s of scenes) if (s.seen) s.draw(t, dt);
  };
  requestAnimationFrame(frame);

  const button = document.querySelector('.pause');
  if (button) {
    button.hidden = false;
    button.addEventListener('click', () => {
      paused = !paused;
      button.textContent = paused ? 'Play' : 'Pause';
      button.setAttribute('aria-label', `${button.textContent} the example call`);
    });
  }
}
