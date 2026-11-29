// All geometry is stored in model coordinates. Only this view flips the y-axis.
const TAU = 2 * Math.PI;
const rad = deg => deg * Math.PI / 180;
const deg = angle => angle * 180 / Math.PI;
const wrap = a => (a % TAU + TAU) % TAU;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clean = v => Number(v.toPrecision(13));
const COLORS = { surface: "#142731", grid: "#213641", major: "#2c424d",
    axis: "#4c6772", text: "#91a6af", body: "#182f39", curve: "#7edcc7",
    fluid: "#8daebf", boundary: "#90f1d2", ghost: "#e49a83", selected: "#ffc272" };

function arcInfo(curve) {
    const [x, y, radius, a, sweep] = curve.values;
    return { x, y, r: radius, a: curve.kind === "circle" ? 0 : rad(a),
        span: curve.kind === "circle" ? (a === "cw" ? -TAU : TAU) : rad(sweep) };
}

function pointAt(curve, t) {
    if (curve.kind === "line") {
        const [x, y, xx, yy] = curve.values;
        return [x + (xx-x)*t, y + (yy-y)*t];
    }
    const {x, y, r, a, span} = arcInfo(curve);
    return [x + r * Math.cos(a + span*t), y + r * Math.sin(a + span*t)];
}

function onArc(angle, a, span) {
    return wrap(span >= 0 ? angle-a : a-angle) <= Math.abs(span) + 1e-10;
}

function distanceToCurve(p, curve) {
    const [x,y] = p;
    if (curve.kind === "line") {
        const [ax,ay,bx,by] = curve.values, dx = bx-ax, dy = by-ay;
        const u = Math.max(0, Math.min(1, ((x-ax)*dx + (y-ay)*dy)/(dx*dx + dy*dy || 1)));
        return Math.hypot(x-ax-u*dx, y-ay-u*dy);
    }
    const arc = arcInfo(curve);
    if (curve.kind === "circle" || onArc(Math.atan2(y-arc.y, x-arc.x), arc.a, arc.span))
        return Math.abs(Math.hypot(x-arc.x, y-arc.y) - arc.r);
    return Math.min(dist(p, pointAt(curve,0)), dist(p, pointAt(curve,1)));
}

function throughThreePoints(p, q, r) {
    const [x,y] = p, a = q[0]-x, b = q[1]-y, c = r[0]-x, d = r[1]-y;
    const det = 2*(a*d-b*c);
    if (Math.abs(det) <= 1e-8 * Math.max(a*a+b*b, c*c+d*d)) return null;
    const i = ((a*a+b*b)*d-(c*c+d*d)*b)/det;
    const j = (a*(c*c+d*d)-c*(a*a+b*b))/det;
    const start = Math.atan2(-j,-i), mid = Math.atan2(b-j,a-i), end = Math.atan2(d-j,c-i);
    const positive = wrap(end-start);
    const span = wrap(mid-start) <= positive ? positive : positive-TAU;
    return [x+i, y+j, Math.hypot(i,j), deg(start), deg(span)].map(clean);
}

function niceStep(requested) {
    const base = 10 ** Math.floor(Math.log10(requested));
    return [1,2,5,10].find(m => m * base >= requested) * base;
}
function valueLabel(v, step) {
    if (Math.abs(v) < step*1e-6) return "0";
    return Number(v.toPrecision(7)).toString();
}

export class Viewport {
    constructor(canvas, callbacks = {}) {
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        this.cb = callbacks;
        this.model = {loops:[]};
        this.points = [];
        this.selection = [-1,-1];
        this.hover = [-1,-1];
        this.options = {grid:true, geometry:true, particles:true, interior:true, boundary:true, ghosts:true};
        this.tool = "select";
        this.draft = [];
        this.cx = 0.5; this.cy = 0.5; this.scale = 100; this.fitScale = 100;
        this.w = 1; this.h = 1; this.frame = 0; this.autoFit = true;
        this.observer = new ResizeObserver(() => this.resize());
        this.observer.observe(canvas);
        canvas.addEventListener("pointerdown", e => this.down(e));
        canvas.addEventListener("pointermove", e => this.move(e));
        canvas.addEventListener("pointerup", e => this.up(e));
        canvas.addEventListener("pointercancel", () => { this.drag = null; });
        canvas.addEventListener("pointerleave", () => {
            if (!this.drag) { this.hover = [-1,-1]; this.cursor = null; this.paint(); }
        });
        canvas.addEventListener("wheel", e => {
            e.preventDefault();
            this.zoom(Math.exp(-Math.max(-150, Math.min(150, e.deltaY))*0.0033), this.screen(e));
        }, {passive:false});
        canvas.addEventListener("dblclick", () => { if (this.tool === "select" || this.tool === "pan") this.fit(); });
        canvas.addEventListener("contextmenu", e => { e.preventDefault(); this.cb.onCancel?.(); });
        this.resize();
    }
    resize() {
        const box = this.canvas.getBoundingClientRect();
        if (!box.width || !box.height) return;
        this.w = box.width; this.h = box.height;
        this.dpr = Math.min(window.devicePixelRatio || 1, 3);
        this.canvas.width = Math.round(this.w * this.dpr);
        this.canvas.height = Math.round(this.h * this.dpr);
        if (this.autoFit) this.fit(); else this.paint();
    }
    setModel(model, fit=false) { this.model = model || {loops:[]}; this.hover = [-1,-1]; if (fit) this.fit(); else this.paint(); }
    setPoints(points) {
        this.points = points || [];
        if (this.autoFit && this.points.length) this.fit(); else this.paint();
    }
    setSelection(loopIndex=-1, curveIndex=-1) { this.selection = [loopIndex,curveIndex]; this.paint(); }
    setOptions(options) { Object.assign(this.options,options); this.paint(); }
    setTool(tool, context={}) {
        this.tool = tool;
        this.draft = (tool === "line" || tool === "arc") && context.start ? [[...context.start]] : [];
        this.cursor = null;
        this.canvas.style.cursor = tool === "select" ? "default" : tool === "pan" ? "grab" : "crosshair";
        this.hint(); this.paint();
    }
    hint() {
        const n = this.draft.length;
        const msg = this.tool === "line" ? (n ? "单击放置下一端点 · 可吸附到已有端点" : "单击线段起点") :
            this.tool === "circle" ? (n ? "单击圆周上的一点" : "单击圆心") :
            this.tool === "arc" ? ["单击圆弧起点","单击圆弧经过的一点","单击圆弧终点"][n] :
            this.tool === "pan" ? "拖动平移 · 滚轮缩放" : "";
        this.cb.onHint?.(msg);
    }
    fit() {
        let xmin=Infinity, ymin=Infinity, xmax=-Infinity, ymax=-Infinity;
        const include = ([x,y]) => {
            if (!Number.isFinite(x) || !Number.isFinite(y)) return;
            xmin=Math.min(xmin,x); ymin=Math.min(ymin,y); xmax=Math.max(xmax,x); ymax=Math.max(ymax,y);
        };
        for (const loop of this.model.loops) for (const c of loop.curves) {
            include(pointAt(c,0)); include(pointAt(c,1));
            if (c.kind !== "line") {
                const a = arcInfo(c);
                for (let n=0; n<4; n++) if (c.kind === "circle" || onArc(n*Math.PI/2,a.a,a.span))
                    include([a.x+a.r*Math.cos(n*Math.PI/2), a.y+a.r*Math.sin(n*Math.PI/2)]);
            }
        }
        for (const p of this.points) include(p);
        if (!Number.isFinite(xmin)) { xmin=0; ymin=0; xmax=2; ymax=1.2; }
        const extent = Math.max(xmax-xmin, ymax-ymin) || 1;
        this.cx=(xmin+xmax)/2; this.cy=(ymin+ymax)/2;
        this.scale = Math.max(1e-12,Math.min(this.w*.84/Math.max(xmax-xmin,extent*.08),
                                             this.h*.76/Math.max(ymax-ymin,extent*.08)));
        this.fitScale=this.scale; this.autoFit=true; this.cb.onZoom?.(1); this.paint();
    }
    zoom(factor, anchor=[this.w/2,this.h/2]) {
        const p = this.world(anchor);
        this.scale = Math.max(this.fitScale*.0125,Math.min(this.fitScale*1000,this.scale*factor));
        const q = this.world(anchor);
        this.cx+=p[0]-q[0]; this.cy+=p[1]-q[1]; this.autoFit=false;
        this.cb.onZoom?.(this.scale/this.fitScale); this.paint();
    }
    screen(event) { const r=this.canvas.getBoundingClientRect(); return [event.clientX-r.left,event.clientY-r.top]; }
    world([x,y]) { return [this.cx+(x-this.w/2)/this.scale,this.cy-(y-this.h/2)/this.scale]; }
    pixel([x,y]) { return [(x-this.cx)*this.scale+this.w/2,(this.cy-y)*this.scale+this.h/2]; }
    snap(p, shift) {
        let nearest = 9/this.scale, found=null;
        for (const l of this.model.loops) for (const c of l.curves) {
            if (c.kind === "circle") continue;
            for (const u of [0,1]) {
                const q = pointAt(c,u), d=dist(p,q);
                if (d < nearest) { nearest=d; found=q; }
            }
        }
        if (found) return found;
        const step=niceStep(78/this.scale)/5;
        return p.map(v => clean(shift ? Math.round(v/step)*step : v));
    }
    pick(p) {
        let hit=[-1,-1], best=9/this.scale;
        this.model.loops.forEach((l,i) => l.curves.forEach((c,j) => {
            const d=distanceToCurve(p,c);
            if (d<=best) { best=d; hit=[i,j]; }
        }));
        return hit;
    }
    down(e) {
        if (e.button !== 0 && e.button !== 1) return;
        this.canvas.setPointerCapture(e.pointerId);
        const s=this.screen(e);
        this.drag={start:s,last:s, moved:false, pan:e.button===1 || this.tool==="pan" || this.tool==="select"};
        if (e.button===1 || this.tool==="pan") this.canvas.style.cursor="grabbing";
    }
    move(e) {
        const s=this.screen(e), d=this.drag;
        if (d) {
            if (dist(s,d.start)>3) d.moved=true;
            if (d.moved && d.pan) {
                this.cx-=(s[0]-d.last[0])/this.scale; this.cy+=(s[1]-d.last[1])/this.scale;
                this.autoFit=false; this.canvas.style.cursor="grabbing";
            }
            d.last=s;
        }
        let p=this.world(s);
        if (this.tool!=="select" && this.tool!=="pan") p=this.snap(p,e.shiftKey);
        this.cursor=p;
        if (this.tool==="select" && !d) {
            this.hover=this.pick(p);
            this.canvas.style.cursor=this.hover[0]>=0 ? "pointer" : "default";
        }
        this.cb.onMove?.(...p); this.paint();
    }
    up(e) {
        if (!this.drag) return;
        const clicked=!this.drag.moved && e.button===0;
        this.drag=null;
        const s=this.screen(e), p=this.world(s);
        if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
        this.canvas.style.cursor=this.tool==="pan"?"grab":this.tool==="select"?"default":"crosshair";
        if (!clicked || this.tool==="pan") return;
        if (this.tool==="select") { this.cb.onPick?.(...this.pick(p)); return; }
        const q=this.snap(p,e.shiftKey);
        if (this.draft.length && dist(this.draft.at(-1),q)*this.scale<1) return;
        this.draft.push(q);
        if (this.tool==="line" && this.draft.length===2) {
            const values=this.draft.flat(); this.draft=[q]; this.cb.onDraw?.("line",values);
        } else if (this.tool==="circle" && this.draft.length===2) {
            const [a,b]=this.draft; this.draft=[]; this.cb.onDraw?.("circle",[...a,clean(dist(a,b))]);
        } else if (this.tool==="arc" && this.draft.length===3) {
            const values=throughThreePoints(...this.draft);
            if (!values) { this.draft.pop(); this.cb.onHint?.("三点共线，请重新选择圆弧终点"); this.paint(); return; }
            this.draft=[q]; this.cb.onDraw?.("arc",values);
        }
        this.hint(); this.paint();
    }
    paint() {
        if (!this.frame) this.frame=requestAnimationFrame(()=>{this.frame=0; this.render();});
    }
    trace(c, move=true) {
        const g=this.ctx, start=this.pixel(pointAt(c,0));
        if (move) g.moveTo(...start); else g.lineTo(...start);
        if (c.kind==="line") { g.lineTo(...this.pixel(pointAt(c,1))); return; }
        const a=arcInfo(c), center=this.pixel([a.x,a.y]);
        if (Number.isFinite(a.r) && a.r>0) g.arc(...center,a.r*this.scale,-a.a,-(a.a+a.span),a.span>0);
    }
    drawGrid() {
        const g=this.ctx, [left,top]=this.world([0,0]), [right,bottom]=this.world([this.w,this.h]);
        const major=niceStep(78/this.scale), minor=major/5;
        const grid=(step,color,ticks) => {
            g.strokeStyle=color; g.lineWidth=1; g.beginPath();
            g.fillStyle=COLORS.text; g.font="10px Consolas, monospace";
            for(let i=Math.ceil(left/step),n=0; i<=Math.floor(right/step) && n<600; i++,n++){
                const x=this.pixel([i*step,0])[0];
                g.moveTo(x,0); g.lineTo(x,this.h);
                if(ticks && x>34 && x<this.w-21) g.fillText(valueLabel(i*step,step),x+3,this.h-8);
            }
            for(let i=Math.ceil(bottom/step),n=0; i<=Math.floor(top/step) && n<600; i++,n++){
                const y=this.pixel([0,i*step])[1];
                g.moveTo(0,y); g.lineTo(this.w,y);
                if(ticks && y>27 && y<this.h-25) g.fillText(valueLabel(i*step,step),7,y-4);
            }
            g.stroke();
        };
        grid(minor,COLORS.grid,false); grid(major,COLORS.major,true);
        const [ox,oy]=this.pixel([0,0]);
        g.strokeStyle=COLORS.axis; g.beginPath(); g.moveTo(ox,0); g.lineTo(ox,this.h);
        g.moveTo(0,oy); g.lineTo(this.w,oy); g.stroke();
    }
    drawGeometry() {
        const g=this.ctx;
        g.beginPath();
        for(const loop of this.model.loops) {
            const curves=loop.curves;
            if (!curves.length || !curves.every((c,j)=>dist(pointAt(c,1),pointAt(curves[(j+1)%curves.length],0))*this.scale < .1)) continue;
            curves.forEach((c,j)=>this.trace(c,j===0)); g.closePath();
        }
        g.fillStyle=COLORS.body; g.fill("evenodd");
        g.beginPath();
        for(const loop of this.model.loops) for(const c of loop.curves) this.trace(c);
        g.strokeStyle=COLORS.curve; g.lineWidth=1.25; g.stroke();
    }
    drawPoints() {
        const g=this.ctx, h=this.model.spacing || .02, o=this.options;
        const pitch=h*this.scale;
        const r=Math.min(2.35,Math.max(.8,pitch*.15));
        const batches=[[],[],[],[]];
        for(const p of this.points) {
            const kind=p[2];
            if (kind===0 && !o.interior || (kind===1 || kind===2) && !o.boundary || kind===3 && !o.ghosts) continue;
            const [x,y]=this.pixel(p);
            if (x>=-3 && x<=this.w+3 && y>=-3 && y<=this.h+3) batches[kind]?.push([x,y]);
        }
        [0,3,1,2].forEach(k=>{
            const s=k===2?r+1:k===1?r+.45:r;
            g.fillStyle=[COLORS.fluid,COLORS.boundary,COLORS.boundary,COLORS.ghost][k];
            g.beginPath(); for(const [x,y] of batches[k]) { g.moveTo(x+s,y); g.arc(x,y,s,0,TAU); }
            g.fill();
        });
    }
    highlight(ids, selected) {
        const [i,j]=ids, l=this.model.loops[i], g=this.ctx;
        if (!l || !this.options.geometry) return;
        const curves=j<0?l.curves:l.curves.slice(j,j+1);
        g.beginPath(); for(const c of curves) this.trace(c);
        g.strokeStyle=selected?COLORS.selected:"#d2ecdd"; g.lineWidth=selected?1.85:1.5; g.stroke();
        if (selected && j>=0 && curves.length) {
            g.fillStyle=COLORS.selected;
            for (const u of [0,1]) {const [x,y]=this.pixel(pointAt(curves[0],u));g.fillRect(x-3,y-3,6,6);}
        }
    }
    render() {
        const g=this.ctx;
        g.setTransform(this.dpr||1,0,0,this.dpr||1,0,0);
        g.fillStyle=COLORS.surface; g.fillRect(0,0,this.w,this.h);
        if(this.options.grid) this.drawGrid();
        if(this.options.geometry) this.drawGeometry();
        if(this.tool==="select" && this.hover[0]>=0) this.highlight(this.hover,false);
        if(this.selection[0]>=0) this.highlight(this.selection,true);
        if(this.options.particles) this.drawPoints();
        if(this.draft.length && this.cursor) {
            const a=this.draft[0], b=this.cursor;
            g.strokeStyle=COLORS.selected; g.lineWidth=1.5; g.setLineDash([5,4]); g.beginPath();
            const arc=this.tool==="arc" && this.draft.length===2 && throughThreePoints(a,this.draft[1],b);
            if(arc) this.trace({kind:"arc",values:arc});
            else if(this.tool==="circle") { g.arc(...this.pixel(a),dist(a,b)*this.scale,0,TAU); }
            else {g.moveTo(...this.pixel(a)); for(const p of this.draft.slice(1)) g.lineTo(...this.pixel(p)); g.lineTo(...this.pixel(b));}
            g.stroke(); g.setLineDash([]); g.fillStyle=COLORS.selected;
            for(const p of this.draft){const [x,y]=this.pixel(p); g.fillRect(x-3,y-3,6,6);}
        }
    }
}
