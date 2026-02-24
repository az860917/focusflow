import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from "recharts";

// ─── Constants ────────────────────────────────────────────────────────────────

const DEFAULT_DURATIONS = { pomodoro: 25*60, short: 5*60, long: 15*60 };

const MODE_META = {
  pomodoro: { label: "專注",   color: "#e8503a" },
  short:    { label: "短休息", color: "#3a9de8" },
  long:     { label: "長休息", color: "#2ecc8a" },
  custom:   { label: "自訂",   color: "#8b5cf6" },
};

const PRIORITY_CONFIG = {
  high: { label: "高", color: "#e8503a", bg: "rgba(232,80,58,0.1)"  },
  mid:  { label: "中", color: "#f59e0b", bg: "rgba(245,158,11,0.1)" },
  low:  { label: "低", color: "#3a9de8", bg: "rgba(58,157,232,0.1)" },
};

const PRESET_TAGS = ["工作", "學習", "個人", "設計", "開發", "其他"];
const TAG_COLORS  = ["#e8503a","#f59e0b","#2ecc8a","#3a9de8","#8b5cf6","#ec4899","#06b6d4","#84cc16"];

const INITIAL_TASKS = [
  { id:1, text:"設計作品集首頁 UI",       priority:"high", tags:["設計"],    done:false, pomodoros:2 },
  { id:2, text:"整理 GitHub repository", priority:"mid",  tags:["開發"],    done:false, pomodoros:1 },
  { id:3, text:"撰寫 README 文件",        priority:"low",  tags:["開發"],    done:true,  pomodoros:1 },
];

const RINGTONES = {
  classic: { label:"🔔 經典三音", play:(p)=>{ p(523,.3,"sine",.25); setTimeout(()=>p(659,.3,"sine",.25),160); setTimeout(()=>p(784,.7,"sine",.3),320); } },
  bell:    { label:"🎵 清脆鐘聲", play:(p)=>{ p(1047,.6,"sine",.2); setTimeout(()=>p(1047,.4,"sine",.12),700); setTimeout(()=>p(1047,.3,"sine",.07),1100); } },
  digital: { label:"🤖 電子嗶嗶", play:(p)=>{ [0,120,240,360].forEach(d=>setTimeout(()=>p(880,.09,"square",.15),d)); } },
  chime:   { label:"✨ 空靈風鈴", play:(p)=>{ [[784,0],[988,120],[1175,260],[1568,430]].forEach(([f,d])=>setTimeout(()=>p(f,.5,"sine",.15),d)); } },
  zen:     { label:"🪘 禪意深鐘", play:(p)=>{ p(220,1.5,"sine",.3); setTimeout(()=>p(165,2,"sine",.15),300); } },
};

const THEMES = {
  dark: {
    bg:"#0e0e12", bgCard:"#17171f", bgSubtle:"#1d1d27", bgInput:"#13131a",
    border:"#252532", borderHover:"#38384a",
    text:"#eeeae4", textSub:"#888898", textMuted:"#44445a",
    taskBg:"#1a1a24", taskDone:"#111118",
    shadow:"0 2px 12px rgba(0,0,0,0.4)", shadowCard:"0 8px 32px rgba(0,0,0,0.5)",
    chartBg:"#1d1d27", chartGrid:"#25253280",
  },
  light: {
    bg:"#f4f2ef", bgCard:"#ffffff", bgSubtle:"#f0eee9", bgInput:"#f8f6f3",
    border:"#e2ddd8", borderHover:"#c8c2bc",
    text:"#1a1814", textSub:"#7a746e", textMuted:"#b8b2ac",
    taskBg:"#faf8f5", taskDone:"#f4f2ef",
    shadow:"0 2px 8px rgba(0,0,0,0.07)", shadowCard:"0 4px 24px rgba(0,0,0,0.1)",
    chartBg:"#f0eee9", chartGrid:"#e2ddd880",
  },
};

// ─── localStorage ─────────────────────────────────────────────────────────────
function load(key, fb) { try { const v=localStorage.getItem(key); return v!==null?JSON.parse(v):fb; } catch { return fb; } }
function save(key, val) { try { localStorage.setItem(key,JSON.stringify(val)); } catch {} }

// ─── Date helpers ─────────────────────────────────────────────────────────────
const todayKey = () => new Date().toISOString().slice(0,10); // "2026-02-23"
const weekKeys = () => {
  const days=[];
  for (let i=6;i>=0;i--) {
    const d=new Date(); d.setDate(d.getDate()-i);
    days.push(d.toISOString().slice(0,10));
  }
  return days;
};
const DAY_LABELS = ["日","一","二","三","四","五","六"];
const dayLabel = (dateStr) => {
  const d = new Date(dateStr+"T00:00:00");
  return DAY_LABELS[d.getDay()];
};

// ─── Web Audio ────────────────────────────────────────────────────────────────
function useAudio() {
  const ctxRef = useRef(null);
  const getCtx = () => { if (!ctxRef.current) ctxRef.current=new (window.AudioContext||window.webkitAudioContext)(); return ctxRef.current; };
  const playTone = useCallback((freq,dur,type="sine",gain=0.3)=>{
    try {
      const ctx=getCtx(),osc=ctx.createOscillator(),gn=ctx.createGain();
      osc.connect(gn); gn.connect(ctx.destination);
      osc.type=type; osc.frequency.setValueAtTime(freq,ctx.currentTime);
      gn.gain.setValueAtTime(gain,ctx.currentTime);
      gn.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime+dur);
      osc.start(ctx.currentTime); osc.stop(ctx.currentTime+dur);
    } catch {}
  },[]);
  return { playTone };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
let _id=100;
const nextId=()=>++_id;
const fmt=(s)=>`${Math.floor(s/60).toString().padStart(2,"0")}:${(s%60).toString().padStart(2,"0")}`;

// ─── Custom Tooltip for chart ─────────────────────────────────────────────────
function ChartTooltip({ active, payload, label, T }) {
  if (!active||!payload?.length) return null;
  return (
    <div style={{background:T.bgCard,border:`1px solid ${T.border}`,borderRadius:10,padding:"8px 12px",fontSize:12,color:T.text,boxShadow:T.shadow}}>
      <div style={{color:T.textSub,marginBottom:2}}>{label}</div>
      <div style={{fontWeight:600}}>🍅 {payload[0].value} 個番茄</div>
    </div>
  );
}

// ─── Tag Chip ──────────────────────────────────────────────────────────────────
function TagChip({ tag, allTags, onRemove, T }) {
  const idx = allTags.indexOf(tag) % TAG_COLORS.length;
  const c = TAG_COLORS[idx] ?? "#8b5cf6";
  return (
    <span style={{display:"inline-flex",alignItems:"center",gap:3,padding:"2px 8px",borderRadius:999,fontSize:11,fontWeight:500,background:c+"22",color:c,border:`1px solid ${c}44`}}>
      {tag}
      {onRemove && <span onClick={onRemove} style={{cursor:"pointer",fontSize:13,lineHeight:1,marginLeft:1,opacity:.7}}>×</span>}
    </span>
  );
}

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function App() {

  // ── PWA install prompt ───────────────────────────────────────────────────
  const [installPrompt, setInstallPrompt] = useState(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    // Catch the browser's beforeinstallprompt event
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
      setShowInstallBanner(true);
    };
    window.addEventListener("beforeinstallprompt", handler);

    // Check if already installed (standalone mode)
    if (window.matchMedia("(display-mode: standalone)").matches) {
      setIsInstalled(true);
    }
    window.addEventListener("appinstalled", () => {
      setIsInstalled(true);
      setShowInstallBanner(false);
      setInstallPrompt(null);
    });

    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === "accepted") {
      setShowInstallBanner(false);
      setInstallPrompt(null);
    }
  };

  // ── Persisted state ──────────────────────────────────────────────────────
  const [isDark,setIsDark]         = useState(()=>load("ff_dark",true));
  const [mode,setMode]             = useState(()=>load("ff_mode","pomodoro"));
  const [durations,setDurations]   = useState(()=>load("ff_dur3",DEFAULT_DURATIONS));
  const [customSecs,setCustomSecs] = useState(()=>load("ff_csecs",10*60));
  const [cycles,setCycles]         = useState(()=>load("ff_cycles",0));
  const [tasks,setTasks]           = useState(()=>load("ff_tasks",INITIAL_TASKS));
  const [activeTask,setActiveTask] = useState(()=>load("ff_active",null));
  const [soundOn,setSoundOn]       = useState(()=>load("ff_sound",true));
  const [ringtone,setRingtone]     = useState(()=>load("ff_ring","classic"));
  // Stats: { "2026-02-23": 4, ... }
  const [stats,setStats]           = useState(()=>load("ff_stats",{}));
  // User-defined tags (beyond presets)
  const [userTags,setUserTags]     = useState(()=>load("ff_tags",[]));
  const [timeLeft,setTimeLeft]     = useState(()=>{
    const sv=load("ff_tl3",null),dur=load("ff_dur3",DEFAULT_DURATIONS),m=load("ff_mode","pomodoro");
    if (sv!==null) return sv;
    return m==="custom"?load("ff_csecs",10*60):(dur[m]??25*60);
  });

  // ── UI state ─────────────────────────────────────────────────────────────
  const [isRunning,setIsRunning]           = useState(false);
  const [activeTab,setActiveTab]           = useState("tasks"); // "tasks" | "stats"
  const [showSettings,setShowSettings]     = useState(false);
  const [settingsTab,setSettingsTab]       = useState("time");
  const [draftDur,setDraftDur]             = useState(DEFAULT_DURATIONS);
  const [draftRing,setDraftRing]           = useState("classic");
  const [newTaskText,setNewTaskText]       = useState("");
  const [newTaskPrio,setNewTaskPrio]       = useState("mid");
  const [newTaskTags,setNewTaskTags]       = useState([]);
  const [newTagInput,setNewTagInput]       = useState("");
  const [showInput,setShowInput]           = useState(false);
  const [filterTag,setFilterTag]           = useState(null);
  const [dragId,setDragId]                 = useState(null);
  const [dragOverId,setDragOverId]         = useState(null);
  const [completedFlash,setCompletedFlash] = useState(false);
  const [isRinging,setIsRinging]           = useState(false);
  const [statsRange,setStatsRange]         = useState("week"); // "week" | "today"

  const dragNodeRef    = useRef(null);
  const intervalRef    = useRef(null);
  const alarmIntervalRef = useRef(null);
  const isRingingRef   = useRef(false);
  const { playTone }   = useAudio();
  const soundOnRef     = useRef(soundOn);
  const ringRef        = useRef(ringtone);
  const activeRef      = useRef(activeTask);
  useEffect(()=>{ soundOnRef.current=soundOn; },[soundOn]);
  useEffect(()=>{ ringRef.current=ringtone; },[ringtone]);
  useEffect(()=>{ activeRef.current=activeTask; },[activeTask]);

  // ── Derived ──────────────────────────────────────────────────────────────
  const T       = THEMES[isDark?"dark":"light"];
  const curDur  = mode==="custom"?customSecs:(durations[mode]??25*60);
  const progress = curDur>0?1-timeLeft/curDur:0;
  const color   = MODE_META[mode]?.color??"#8b5cf6";
  const allTags = useMemo(()=>[...new Set([...PRESET_TAGS,...userTags])],[userTags]);
  const filteredPending = tasks.filter(t=>!t.done && (filterTag===null || (t.tags??[]).includes(filterTag)));
  const filteredDone    = tasks.filter(t=>t.done  && (filterTag===null || (t.tags??[]).includes(filterTag)));

  // ── Persist ───────────────────────────────────────────────────────────────
  useEffect(()=>{ save("ff_dark",isDark); },[isDark]);
  useEffect(()=>{ save("ff_mode",mode); },[mode]);
  useEffect(()=>{ save("ff_dur3",durations); },[durations]);
  useEffect(()=>{ save("ff_csecs",customSecs); },[customSecs]);
  useEffect(()=>{ save("ff_cycles",cycles); },[cycles]);
  useEffect(()=>{ save("ff_tasks",tasks); },[tasks]);
  useEffect(()=>{ save("ff_active",activeTask); },[activeTask]);
  useEffect(()=>{ save("ff_sound",soundOn); },[soundOn]);
  useEffect(()=>{ save("ff_ring",ringtone); },[ringtone]);
  useEffect(()=>{ save("ff_stats",stats); },[stats]);
  useEffect(()=>{ save("ff_tags",userTags); },[userTags]);
  useEffect(()=>{ save("ff_tl3",timeLeft); },[timeLeft]);

  // ── Stats helpers ─────────────────────────────────────────────────────────
  const recordPomodoro = useCallback(()=>{
    const key=todayKey();
    setStats(prev=>({...prev,[key]:(prev[key]??0)+1}));
  },[]);

  const chartData = useMemo(()=>{
    const keys = statsRange==="week" ? weekKeys() : [todayKey()];
    return keys.map(k=>({ day: dayLabel(k), date:k, count: stats[k]??0 }));
  },[stats,statsRange]);

  const totalToday = stats[todayKey()]??0;
  const totalWeek  = weekKeys().reduce((s,k)=>s+(stats[k]??0),0);
  const bestDay    = weekKeys().reduce((best,k)=>(stats[k]??0)>(stats[best]??0)?k:best, weekKeys()[0]);

  // ── Alarm ────────────────────────────────────────────────────────────────
  const RING_DURATIONS = { classic:1200,bell:1600,digital:600,chime:1800,zen:2800 };

  const stopAlarm = useCallback(()=>{
    if (alarmIntervalRef.current){ clearInterval(alarmIntervalRef.current); alarmIntervalRef.current=null; }
    isRingingRef.current=false;
    setIsRinging(false);
    setCompletedFlash(false);
  },[]);

  const startAlarm = useCallback(()=>{
    isRingingRef.current=true;
    setIsRinging(true);
    setCompletedFlash(true);
    setTimeout(()=>setCompletedFlash(false),1000);
    if (!soundOnRef.current) return;
    const key=ringRef.current;
    const interval=(RING_DURATIONS[key]??1500)+300;
    RINGTONES[key]?.play(playTone);
    alarmIntervalRef.current=setInterval(()=>{
      if (!isRingingRef.current){ clearInterval(alarmIntervalRef.current); return; }
      RINGTONES[ringRef.current]?.play(playTone);
    },interval);
  },[playTone]);

  // ── Timer ────────────────────────────────────────────────────────────────
  const tick = useCallback(()=>{
    setTimeLeft(prev=>{
      if (prev<=1){
        setIsRunning(false);
        if (mode==="pomodoro"){
          setCycles(c=>c+1);
          recordPomodoro();
          setTasks(ts=>ts.map(t=>t.id===activeRef.current?{...t,pomodoros:t.pomodoros+1}:t));
        }
        startAlarm();
        return 0;
      }
      return prev-1;
    });
  },[mode,startAlarm,recordPomodoro]);

  useEffect(()=>{
    if (isRunning) intervalRef.current=setInterval(tick,1000);
    else clearInterval(intervalRef.current);
    return ()=>clearInterval(intervalRef.current);
  },[isRunning,tick]);

  const switchMode = m=>{ stopAlarm(); setMode(m); setIsRunning(false); setTimeLeft(m==="custom"?customSecs:(durations[m]??25*60)); };
  const toggleTimer = ()=>{
    if (isRingingRef.current) stopAlarm();
    if (timeLeft===0){
      const fresh=mode==="custom"?customSecs:(durations[mode]??25*60);
      setTimeLeft(fresh);
      if (soundOnRef.current) playTone(330,.12,"sine",.1);
      setIsRunning(true);
    } else {
      if (!isRunning && soundOnRef.current) playTone(330,.12,"sine",.1);
      setIsRunning(r=>!r);
    }
  };
  const resetTimer = ()=>{ stopAlarm(); setIsRunning(false); setTimeLeft(mode==="custom"?customSecs:(durations[mode]??25*60)); };

  // ── Settings ─────────────────────────────────────────────────────────────
  const openSettings = ()=>{ setDraftDur({...durations}); setDraftRing(ringtone); setSettingsTab("time"); setShowSettings(true); };
  const saveSettings = ()=>{
    const cl=(v,mn,mx)=>Math.min(mx,Math.max(mn,v));
    const nd={ pomodoro:cl(draftDur.pomodoro,60,99*60),short:cl(draftDur.short,60,99*60),long:cl(draftDur.long,60,99*60) };
    setDurations(nd); setRingtone(draftRing);
    setIsRunning(false);
    setTimeLeft(mode==="custom"?customSecs:(nd[mode]??nd.pomodoro));
    setShowSettings(false);
  };

  // ── Tasks ────────────────────────────────────────────────────────────────
  const addTask = ()=>{
    if (!newTaskText.trim()) return;
    if (soundOnRef.current) playTone(440,.08,"triangle",.12);
    setTasks(prev=>[{id:nextId(),text:newTaskText.trim(),priority:newTaskPrio,tags:[...newTaskTags],done:false,pomodoros:0},...prev]);
    setNewTaskText(""); setNewTaskTags([]); setShowInput(false);
  };

  const addNewTag = ()=>{
    const t=newTagInput.trim();
    if (!t||newTaskTags.includes(t)) return;
    if (!allTags.includes(t)) setUserTags(prev=>[...prev,t]);
    setNewTaskTags(prev=>[...prev,t]);
    setNewTagInput("");
  };

  const toggleDone = id=>{
    const t=tasks.find(t=>t.id===id);
    if (t&&!t.done&&soundOnRef.current){ playTone(880,.15,"sine",.15); setTimeout(()=>playTone(1047,.25,"sine",.15),100); }
    setTasks(prev=>prev.map(t=>t.id===id?{...t,done:!t.done}:t));
  };

  const deleteTask = id=>{ setTasks(prev=>prev.filter(t=>t.id!==id)); if(activeTask===id) setActiveTask(null); };

  // ── Drag & Drop ──────────────────────────────────────────────────────────
  const handleDragStart=(e,id)=>{ setDragId(id); dragNodeRef.current=e.currentTarget; e.dataTransfer.effectAllowed="move"; setTimeout(()=>{ if(dragNodeRef.current) dragNodeRef.current.style.opacity="0.35"; },0); };
  const handleDragEnter=(e,id)=>{ e.preventDefault(); if(id!==dragId) setDragOverId(id); };
  const handleDragOver=e=>{ e.preventDefault(); e.dataTransfer.dropEffect="move"; };
  const handleDrop=(e,tid)=>{ e.preventDefault(); if(dragId===tid)return; setTasks(prev=>{ const r=[...prev],fi=r.findIndex(t=>t.id===dragId),ti=r.findIndex(t=>t.id===tid); if(fi===-1||ti===-1)return prev; const[m]=r.splice(fi,1); r.splice(ti,0,m); return r; }); setDragId(null); setDragOverId(null); };
  const handleDragEnd=()=>{ if(dragNodeRef.current) dragNodeRef.current.style.opacity="1"; setDragId(null); setDragOverId(null); dragNodeRef.current=null; };

  const R=88, C=2*Math.PI*R, dashOffset=C*(1-progress);
  const secToMS=s=>({m:Math.floor(s/60),s:s%60});

  // ─── CSS ─────────────────────────────────────────────────────────────────
  const css=`
    @import url('https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;0,9..40,600&family=DM+Mono:wght@400;500&display=swap');
    *,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}
    html,body{background:${T.bg};min-height:100vh;}
    body{transition:background 0.3s;}

    .app-wrap{min-height:100vh;background:${T.bg};color:${T.text};font-family:'DM Sans',sans-serif;padding:28px 20px 60px;transition:background 0.3s,color 0.3s;}
    .app-header{max-width:1120px;margin:0 auto 24px;display:flex;align-items:center;gap:10px;}
    .logo{font-size:19px;font-weight:700;letter-spacing:-0.03em;}
    .logo-sep{font-size:12px;color:${T.textMuted};}
    .header-actions{margin-left:auto;display:flex;align-items:center;gap:6px;}
    .icon-btn{background:none;border:1px solid ${T.border};cursor:pointer;color:${T.textSub};padding:6px 10px;border-radius:9px;font-size:13px;line-height:1;transition:all 0.15s;font-family:inherit;}
    .icon-btn:hover{border-color:${T.borderHover};color:${T.text};background:${T.bgSubtle};}
    .theme-btn{background:${T.bgSubtle};border:1px solid ${T.border};cursor:pointer;color:${T.textSub};padding:6px 12px;border-radius:9px;font-size:12px;font-weight:500;line-height:1;transition:all 0.15s;font-family:inherit;display:flex;align-items:center;gap:5px;}
    .theme-btn:hover{border-color:${T.borderHover};color:${T.text};}

    .app-layout{max-width:1120px;margin:0 auto;display:grid;grid-template-columns:1fr;gap:16px;align-items:start;}
    @media(min-width:800px){.app-layout{grid-template-columns:390px 1fr;gap:20px;}}

    .card{background:${T.bgCard};border:1px solid ${T.border};border-radius:20px;padding:22px;box-shadow:${T.shadowCard};transition:background 0.3s,border-color 0.3s;}

    /* Mode tabs */
    .mode-tabs{display:flex;background:${T.bgSubtle};border-radius:11px;padding:3px;gap:2px;margin-bottom:18px;border:1px solid ${T.border};}
    .mode-tab{flex:1;padding:7px 4px;border-radius:9px;border:none;cursor:pointer;font-family:inherit;font-size:11px;font-weight:500;transition:all 0.2s;background:transparent;color:${T.textSub};}
    .mode-tab:hover:not(.active){color:${T.text};}
    .mode-tab.active{color:#fff;font-weight:600;box-shadow:0 2px 8px rgba(0,0,0,0.2);}

    /* Ring flash */
    .ring-flash{animation:ringFlash 0.8s ease;}
    @keyframes ringFlash{0%{filter:drop-shadow(0 0 0 transparent)}50%{filter:drop-shadow(0 0 18px ${color}bb)}100%{filter:drop-shadow(0 0 0 transparent)}}

    /* Timer */
    .time-display{font-family:'DM Mono',monospace;font-size:46px;font-weight:500;letter-spacing:-0.02em;line-height:1;transition:color 0.4s;}
    .ctrl-row{display:flex;gap:8px;align-items:center;}
    .btn-reset{padding:11px 16px;background:${T.bgSubtle};border:1px solid ${T.border};border-radius:11px;color:${T.textSub};font-family:inherit;font-size:13px;font-weight:500;cursor:pointer;transition:all 0.15s;}
    .btn-reset:hover{border-color:${T.borderHover};color:${T.text};}
    .btn-start{flex:1;padding:12px;border:none;border-radius:11px;font-family:inherit;font-size:14px;font-weight:700;cursor:pointer;transition:all 0.15s;letter-spacing:0.02em;}
    .btn-start:hover{transform:translateY(-1px);}
    .btn-start:active{transform:translateY(0);}

    .custom-editor{display:flex;align-items:center;gap:8px;padding:9px 13px;background:${T.bgSubtle};border-radius:11px;border:1px solid rgba(139,92,246,0.3);margin-bottom:14px;}
    .custom-time-input{width:46px;background:transparent;border:none;border-bottom:2px solid rgba(139,92,246,0.4);color:#8b5cf6;font-family:'DM Mono',monospace;font-size:21px;font-weight:500;text-align:center;padding:2px 0;outline:none;-moz-appearance:textfield;transition:border-color 0.2s;}
    .custom-time-input::-webkit-inner-spin-button,.custom-time-input::-webkit-outer-spin-button{-webkit-appearance:none;}
    .custom-time-input:focus{border-bottom-color:#8b5cf6;}

    .cycles-row{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:14px;}
    .pom-dot{width:7px;height:7px;border-radius:50%;display:inline-block;transition:background 0.3s;}

    /* Alarm banner */
    .alarm-banner{display:flex;align-items:center;gap:12px;padding:13px 16px;border-radius:13px;margin-bottom:14px;animation:alarmPulse 0.9s ease infinite alternate;cursor:pointer;}
    @keyframes alarmPulse{from{opacity:.88;transform:scale(1)}to{opacity:1;transform:scale(1.012)}}
    .alarm-stop-btn{margin-left:auto;padding:6px 14px;border-radius:8px;border:none;font-family:inherit;font-size:12px;font-weight:700;cursor:pointer;background:rgba(255,255,255,0.22);color:#fff;transition:background 0.15s;white-space:nowrap;flex-shrink:0;}
    .alarm-stop-btn:hover{background:rgba(255,255,255,0.36);}

    /* Right panel tabs */
    .panel-tabs{display:flex;border-bottom:1px solid ${T.border};margin-bottom:18px;}
    .panel-tab{padding:0 4px 12px;background:none;border:none;cursor:pointer;font-family:inherit;font-size:13px;font-weight:500;color:${T.textSub};transition:all 0.2s;border-bottom:2px solid transparent;margin-bottom:-1px;margin-right:20px;}
    .panel-tab.active{color:${T.text};border-bottom-color:${color};}
    .panel-tab:hover:not(.active){color:${T.text};}

    /* Tag filter bar */
    .tag-filter{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;}
    .tag-filter-btn{padding:4px 12px;border-radius:999px;border:1px solid ${T.border};background:transparent;color:${T.textSub};font-family:inherit;font-size:12px;cursor:pointer;transition:all 0.15s;}
    .tag-filter-btn:hover{border-color:${T.borderHover};color:${T.text};}
    .tag-filter-btn.active{background:${color}22;border-color:${color}66;color:${color};font-weight:600;}

    /* Task items */
    .panel-header{display:flex;align-items:center;gap:8px;margin-bottom:12px;}
    .panel-title{font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${T.textSub};}
    .badge{background:${T.bgSubtle};border:1px solid ${T.border};color:${T.textSub};font-size:11px;font-weight:600;padding:2px 7px;border-radius:999px;}
    .sort-hint{font-size:10px;color:${T.textMuted};margin-left:auto;}

    .task-item{display:flex;align-items:center;gap:9px;padding:10px 13px;border-radius:11px;background:${T.taskBg};border:1px solid ${T.border};cursor:pointer;transition:border-color 0.15s,background 0.15s,transform 0.15s,box-shadow 0.15s;position:relative;overflow:hidden;user-select:none;}
    .task-item:hover{border-color:${T.borderHover};box-shadow:${T.shadow};}
    .task-item.is-active{border-color:${color}55;background:${T.bgSubtle};}
    .task-item.drag-over{border-color:${color}88;transform:scale(1.012);}
    .task-item.is-dragging{opacity:0.35;cursor:grabbing;}
    .task-active-bar{position:absolute;left:0;top:0;bottom:0;width:3px;border-radius:3px 0 0 3px;}
    .drag-handle{color:${T.textMuted};font-size:13px;cursor:grab;flex-shrink:0;transition:color 0.15s;}
    .task-item:hover .drag-handle{color:${T.textSub};}
    .task-check{width:19px;height:19px;border-radius:50%;border:2px solid ${T.border};flex-shrink:0;display:flex;align-items:center;justify-content:center;transition:all 0.2s;cursor:pointer;}
    .task-check:hover{border-color:${T.borderHover};}
    .task-check.done{background:#2ecc8a;border-color:#2ecc8a;}
    .prio-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0;}
    .task-text{font-size:13px;flex:1;line-height:1.4;color:${T.text};}
    .task-text.done{text-decoration:line-through;color:${T.textSub};}
    .task-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:3px;}
    .pom-count{font-size:11px;color:${T.textMuted};flex-shrink:0;}
    .delete-btn{opacity:0;background:none;border:none;color:${T.textMuted};cursor:pointer;font-size:15px;line-height:1;padding:2px 5px;border-radius:6px;transition:all 0.15s;flex-shrink:0;}
    .task-item:hover .delete-btn{opacity:1;}
    .delete-btn:hover{color:#e8503a;background:rgba(232,80,58,0.1);}

    .add-task-btn{width:100%;padding:10px;border-radius:11px;border:2px dashed ${T.border};background:transparent;color:${T.textMuted};font-family:inherit;font-size:13px;cursor:pointer;transition:all 0.2s;margin-top:4px;}
    .add-task-btn:hover{border-color:${T.borderHover};color:${T.textSub};}

    .new-task-form{padding:13px;background:${T.bgSubtle};border-radius:12px;border:1px solid ${T.border};display:flex;flex-direction:column;gap:9px;margin-top:4px;}
    .new-task-input{background:${T.bgInput};border:1px solid ${T.border};border-radius:9px;color:${T.text};font-family:inherit;font-size:13px;padding:9px 12px;width:100%;outline:none;transition:border-color 0.2s;}
    .new-task-input:focus{border-color:${color}77;}
    .new-task-input::placeholder{color:${T.textMuted};}
    .prio-btn{padding:4px 10px;border-radius:7px;border:none;cursor:pointer;font-family:inherit;font-size:11px;font-weight:500;transition:all 0.15s;}

    /* Tag input in form */
    .tag-input-row{display:flex;flex-wrap:wrap;gap:5px;align-items:center;}
    .tag-mini-input{background:${T.bgInput};border:1px solid ${T.border};border-radius:7px;color:${T.text};font-family:inherit;font-size:12px;padding:4px 9px;outline:none;width:90px;transition:border-color 0.2s;}
    .tag-mini-input:focus{border-color:${color}55;}
    .tag-mini-input::placeholder{color:${T.textMuted};}
    .tag-preset-btn{padding:3px 9px;border-radius:999px;border:1px dashed ${T.border};background:transparent;color:${T.textSub};font-family:inherit;font-size:11px;cursor:pointer;transition:all 0.15s;}
    .tag-preset-btn:hover{border-color:${T.borderHover};color:${T.text};}

    .done-section{margin-top:18px;padding-top:14px;border-top:1px solid ${T.border};}
    .done-title{font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${T.textMuted};margin-bottom:9px;}

    /* Stats */
    .stats-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:20px;}
    .stat-card{background:${T.bgSubtle};border:1px solid ${T.border};border-radius:14px;padding:14px 12px;text-align:center;}
    .stat-num{font-family:'DM Mono',monospace;font-size:26px;font-weight:500;line-height:1;margin-bottom:4px;}
    .stat-label{font-size:11px;color:${T.textSub};}
    .range-tabs{display:flex;gap:6px;margin-bottom:14px;}
    .range-tab{padding:5px 14px;border-radius:999px;border:1px solid ${T.border};background:transparent;color:${T.textSub};font-family:inherit;font-size:12px;cursor:pointer;transition:all 0.15s;font-weight:500;}
    .range-tab.active{background:${color}22;border-color:${color}66;color:${color};font-weight:600;}
    .range-tab:hover:not(.active){border-color:${T.borderHover};color:${T.text};}
    .chart-title{font-size:11px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:${T.textMuted};margin-bottom:12px;}

    /* Settings */
    .overlay{position:fixed;inset:0;background:${isDark?"rgba(8,8,12,0.82)":"rgba(20,18,16,0.5)"};backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;z-index:200;animation:fadeIn 0.15s;}
    .modal{background:${T.bgCard};border:1px solid ${T.border};border-radius:20px;width:100%;max-width:400px;box-shadow:${T.shadowCard};animation:slideUp 0.2s;overflow:hidden;}
    @keyframes fadeIn{from{opacity:0}to{opacity:1}}
    @keyframes slideUp{from{transform:translateY(16px);opacity:0}to{transform:translateY(0);opacity:1}}
    .modal-header{padding:18px 22px 0;display:flex;align-items:center;}
    .modal-title{font-size:15px;font-weight:600;color:${T.text};}
    .modal-close{margin-left:auto;background:none;border:none;color:${T.textSub};cursor:pointer;font-size:21px;line-height:1;padding:0 4px;transition:color 0.15s;}
    .modal-close:hover{color:${T.text};}
    .tab-bar{display:flex;border-bottom:1px solid ${T.border};margin-top:14px;}
    .tab{flex:1;padding:11px 0;background:none;border:none;cursor:pointer;font-family:inherit;font-size:12px;font-weight:500;color:${T.textSub};transition:all 0.2s;border-bottom:2px solid transparent;margin-bottom:-1px;}
    .tab.active{color:${T.text};border-bottom-color:${color};}
    .tab:hover:not(.active){color:${T.text};}
    .modal-body{padding:20px 22px;}
    .time-row{display:flex;align-items:center;gap:9px;margin-bottom:11px;}
    .mode-dot{width:7px;height:7px;border-radius:50%;flex-shrink:0;}
    .time-label{font-size:13px;color:${T.textSub};flex:1;}
    .time-inputs{display:flex;align-items:center;gap:4px;}
    .step-btn{background:${T.bgSubtle};border:1px solid ${T.border};color:${T.textSub};cursor:pointer;width:26px;height:26px;border-radius:7px;font-size:13px;font-family:inherit;transition:all 0.15s;display:flex;align-items:center;justify-content:center;}
    .step-btn:hover{border-color:${T.borderHover};color:${T.text};}
    .dur-input{width:48px;background:${T.bgInput};border:1px solid ${T.border};border-radius:8px;color:${T.text};font-family:'DM Mono',monospace;font-size:15px;font-weight:500;text-align:center;padding:6px 3px;outline:none;transition:border-color 0.2s;-moz-appearance:textfield;}
    .dur-input::-webkit-inner-spin-button,.dur-input::-webkit-outer-spin-button{-webkit-appearance:none;}
    .dur-input:focus{border-color:${T.borderHover};}
    .colon{color:${T.textMuted};font-size:15px;font-weight:500;}
    .warn-box{font-size:11px;color:${T.textMuted};padding:9px 12px;background:${T.bgSubtle};border-radius:9px;margin-top:8px;border:1px solid ${T.border};}
    .ring-grid{display:flex;flex-direction:column;gap:6px;}
    .ring-card{display:flex;align-items:center;gap:10px;padding:10px 13px;border-radius:10px;border:1px solid ${T.border};cursor:pointer;background:${T.bgSubtle};transition:all 0.15s;}
    .ring-card:hover{border-color:${T.borderHover};}
    .ring-card.selected{border-color:#8b5cf688;background:rgba(139,92,246,0.07);}
    .ring-radio{width:15px;height:15px;border-radius:50%;border:2px solid ${T.borderHover};flex-shrink:0;display:flex;align-items:center;justify-content:center;transition:all 0.15s;}
    .ring-card.selected .ring-radio{border-color:#8b5cf6;background:#8b5cf6;}
    .ring-card.selected .ring-radio::after{content:'';width:5px;height:5px;border-radius:50%;background:#fff;}
    .ring-label{font-size:13px;color:${T.text};flex:1;}
    .preview-btn{background:none;border:1px solid ${T.border};color:${T.textSub};cursor:pointer;border-radius:7px;padding:3px 9px;font-size:11px;font-family:inherit;transition:all 0.15s;}
    .preview-btn:hover{border-color:#8b5cf688;color:#8b5cf6;}
    .sound-row{display:flex;align-items:center;gap:11px;padding:11px 13px;background:${T.bgSubtle};border-radius:11px;margin-bottom:16px;border:1px solid ${T.border};}
    .sound-label{font-size:13px;color:${T.textSub};flex:1;}
    .toggle-sw{position:relative;width:35px;height:19px;flex-shrink:0;}
    .toggle-sw input{opacity:0;width:0;height:0;}
    .toggle-sl{position:absolute;cursor:pointer;inset:0;background:${T.borderHover};border-radius:20px;transition:0.2s;}
    .toggle-sl:before{content:'';position:absolute;width:13px;height:13px;left:3px;top:3px;background:${T.bgCard};border-radius:50%;transition:0.2s;}
    .toggle-sw input:checked + .toggle-sl{background:#2ecc8a88;}
    .toggle-sw input:checked + .toggle-sl:before{transform:translateX(15px);background:#2ecc8a;}
    .modal-footer{display:flex;gap:9px;margin-top:18px;}
    .btn-secondary{flex:1;padding:10px;background:${T.bgSubtle};border:1px solid ${T.border};border-radius:11px;color:${T.textSub};font-size:12px;font-family:inherit;cursor:pointer;transition:all 0.15s;font-weight:500;}
    .btn-secondary:hover{border-color:${T.borderHover};color:${T.text};}
    .btn-primary{flex:2;padding:10px;border:none;border-radius:11px;font-size:13px;font-family:inherit;font-weight:700;cursor:pointer;transition:all 0.15s;}
    .btn-primary:hover{transform:translateY(-1px);}

    .progress-bar{position:fixed;top:0;left:0;height:3px;transition:width 1s linear,background 0.5s;z-index:100;border-radius:0 2px 2px 0;}

    /* PWA install banner */
    .install-banner{
      max-width:1120px;margin:0 auto 16px;
      display:flex;align-items:center;gap:12px;
      padding:12px 18px;border-radius:14px;
      background:linear-gradient(135deg,#8b5cf622,#3a9de822);
      border:1px solid #8b5cf644;
      animation:fadeIn 0.4s ease;
    }
    .install-btn{
      margin-left:auto;padding:7px 16px;border-radius:9px;border:none;
      background:#8b5cf6;color:#fff;font-family:inherit;font-size:12px;
      font-weight:700;cursor:pointer;transition:all 0.15s;white-space:nowrap;flex-shrink:0;
    }
    .install-btn:hover{background:#7c3aed;transform:translateY(-1px);}
    .install-dismiss{background:none;border:none;color:${T.textMuted};cursor:pointer;font-size:18px;line-height:1;padding:0 4px;flex-shrink:0;}

    .app-footer{max-width:1120px;margin:44px auto 0;font-size:11px;color:${T.textMuted};text-align:center;}
  `;

  // ─── Render ──────────────────────────────────────────────────────────────
  return (
    <div className="app-wrap">
      <style>{css}</style>

      {/* Progress bar */}
      <div className="progress-bar" style={{width:`${progress*100}%`,background:`linear-gradient(90deg,${color}99,${color})`}} />

      {/* PWA Install banner */}
      {showInstallBanner && !isInstalled && (
        <div className="install-banner">
          <span style={{fontSize:20}}>📲</span>
          <div>
            <div style={{fontSize:13,fontWeight:600,color:T.text}}>安裝 FocusFlow 到桌面</div>
            <div style={{fontSize:11,color:T.textSub,marginTop:1}}>離線使用，像原生 App 一樣快速</div>
          </div>
          <button className="install-btn" onClick={handleInstall}>立即安裝</button>
          <button className="install-dismiss" onClick={()=>setShowInstallBanner(false)}>×</button>
        </div>
      )}

      {/* ── Settings Modal ─────────────────────────────────────────────── */}
      {showSettings && (
        <div className="overlay" onClick={()=>setShowSettings(false)}>
          <div className="modal" onClick={e=>e.stopPropagation()}>
            <div className="modal-header">
              <span className="modal-title">設定</span>
              <button className="modal-close" onClick={()=>setShowSettings(false)}>×</button>
            </div>
            <div className="tab-bar">
              {[["time","⏱ 時間"],["sound","🔔 鈴聲"]].map(([k,l])=>(
                <button key={k} className={`tab ${settingsTab===k?"active":""}`}
                  style={settingsTab===k?{color:T.text,borderBottomColor:color}:{}}
                  onClick={()=>setSettingsTab(k)}>{l}</button>
              ))}
            </div>
            <div className="modal-body">
              {settingsTab==="time" && (
                <>
                  <div style={{fontSize:11,color:T.textMuted,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:13}}>各模式時間（分 : 秒）</div>
                  {[["pomodoro","專注"],["short","短休息"],["long","長休息"]].map(([k,l])=>{
                    const {m,s}=secToMS(draftDur[k]??25*60);
                    return (
                      <div key={k} className="time-row">
                        <div className="mode-dot" style={{background:MODE_META[k].color}} />
                        <span className="time-label">{l}</span>
                        <div className="time-inputs">
                          <button className="step-btn" onClick={()=>setDraftDur(d=>({...d,[k]:Math.max(60,d[k]-60)}))}>−</button>
                          <input className="dur-input" type="number" min={0} max={99} value={m} onChange={e=>setDraftDur(d=>({...d,[k]:(parseInt(e.target.value)||0)*60+s}))} />
                          <span className="colon">:</span>
                          <input className="dur-input" type="number" min={0} max={59} value={String(s).padStart(2,"0")} onChange={e=>setDraftDur(d=>({...d,[k]:m*60+Math.min(59,parseInt(e.target.value)||0)}))} />
                          <button className="step-btn" onClick={()=>setDraftDur(d=>({...d,[k]:Math.min(99*60,d[k]+60)}))}>+</button>
                        </div>
                      </div>
                    );
                  })}
                  <div className="warn-box">⚠️ 儲存後將重設當前計時器</div>
                </>
              )}
              {settingsTab==="sound" && (
                <>
                  <div className="sound-row">
                    <span className="sound-label">啟用音效提示</span>
                    <label className="toggle-sw"><input type="checkbox" checked={soundOn} onChange={e=>setSoundOn(e.target.checked)} /><span className="toggle-sl" /></label>
                  </div>
                  <div style={{fontSize:11,color:T.textMuted,letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:11}}>計時結束鈴聲</div>
                  <div className="ring-grid">
                    {Object.entries(RINGTONES).map(([k,rt])=>(
                      <div key={k} className={`ring-card ${draftRing===k?"selected":""}`} onClick={()=>setDraftRing(k)}>
                        <div className="ring-radio" />
                        <span className="ring-label">{rt.label}</span>
                        <button className="preview-btn" onClick={e=>{e.stopPropagation();rt.play(playTone);}}>▶ 試聽</button>
                      </div>
                    ))}
                  </div>
                </>
              )}
              <div className="modal-footer">
                <button className="btn-secondary" onClick={()=>setDraftDur(DEFAULT_DURATIONS)}>恢復預設</button>
                <button className="btn-primary" onClick={saveSettings} style={{background:color,color:"#fff",boxShadow:`0 4px 14px ${color}44`}}>儲存設定</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="app-header">
        <span className="logo">FocusFlow</span>
        <span className="logo-sep">/ 番茄鐘</span>
        <div className="header-actions">
          {installPrompt && !isInstalled && (
            <button className="icon-btn" onClick={handleInstall} title="安裝到桌面">📲</button>
          )}
          <button className="theme-btn" onClick={()=>setIsDark(d=>!d)}>{isDark?"☀️ 淺色":"🌙 深色"}</button>
          <button className="icon-btn" onClick={()=>setSoundOn(s=>!s)}>{soundOn?"🔔":"🔕"}</button>
          <button className="icon-btn" onClick={openSettings}>⚙️</button>
        </div>
      </div>

      {/* ── Layout ─────────────────────────────────────────────────────── */}
      <div className="app-layout">

        {/* ── Timer Card ─────────────────────────────────────────────── */}
        <div className="card">
          {isRinging && (
            <div className="alarm-banner" style={{background:color}} onClick={stopAlarm}>
              <span style={{fontSize:19}}>🔔</span>
              <div>
                <div style={{fontSize:13,fontWeight:700,color:"#fff"}}>時間到！</div>
                <div style={{fontSize:11,color:"rgba(255,255,255,0.72)"}}>
                  {mode==="pomodoro"?"專注結束，休息一下":mode==="short"?"短休息結束":mode==="long"?"長休息結束":"計時完成"}
                </div>
              </div>
              <button className="alarm-stop-btn" onClick={e=>{e.stopPropagation();stopAlarm();}}>關閉鬧鐘</button>
            </div>
          )}

          <div className="mode-tabs">
            {Object.entries(MODE_META).map(([k,v])=>(
              <button key={k} className={`mode-tab ${mode===k?"active":""}`} style={mode===k?{background:v.color}:{}} onClick={()=>switchMode(k)}>{v.label}</button>
            ))}
          </div>

          {mode==="custom" && (
            <div className="custom-editor">
              <span style={{fontSize:11,color:T.textSub,flex:1}}>自訂時間</span>
              <input className="custom-time-input" type="number" min={0} max={99} value={Math.floor(customSecs/60)}
                onChange={e=>{ const m=Math.min(99,Math.max(0,parseInt(e.target.value)||0)); const ns=m*60+(customSecs%60); setCustomSecs(ns); if(!isRunning)setTimeLeft(ns); }} />
              <span style={{color:T.textMuted,fontSize:17}}>:</span>
              <input className="custom-time-input" type="number" min={0} max={59} value={String(customSecs%60).padStart(2,"0")}
                onChange={e=>{ const s=Math.min(59,Math.max(0,parseInt(e.target.value)||0)); const ns=Math.floor(customSecs/60)*60+s; setCustomSecs(ns); if(!isRunning)setTimeLeft(ns); }} />
              <span style={{fontSize:10,color:T.textMuted}}>分:秒</span>
            </div>
          )}

          <div style={{display:"flex",justifyContent:"center",marginBottom:18,position:"relative"}}>
            <svg width={196} height={196} style={{transform:"rotate(-90deg)"}} className={completedFlash?"ring-flash":""}>
              <circle cx={98} cy={98} r={R} fill="none" stroke={T.bgSubtle} strokeWidth={10} />
              <circle cx={98} cy={98} r={R} fill="none" stroke={color} strokeWidth={10}
                strokeLinecap="round" strokeDasharray={C} strokeDashoffset={dashOffset}
                style={{transition:"stroke-dashoffset 0.9s linear,stroke 0.5s"}} />
            </svg>
            <div style={{position:"absolute",top:"50%",left:"50%",transform:"translate(-50%,-50%)",textAlign:"center"}}>
              <div className="time-display" style={{color}}>{fmt(timeLeft)}</div>
              <div style={{fontSize:11,color:T.textMuted,marginTop:5}}>
                {(()=>{ const t=tasks.find(t=>t.id===activeTask); if(!t)return "未選擇任務"; return t.text.length>16?t.text.slice(0,16)+"…":t.text; })()}
              </div>
            </div>
          </div>

          <div className="ctrl-row">
            <button className="btn-reset" onClick={resetTimer}>重設</button>
            <button className="btn-start" onClick={toggleTimer} style={{background:color,color:"#fff",boxShadow:`0 4px 18px ${color}44`}}>
              {isRunning?"⏸ 暫停":"▶ 開始"}
            </button>
          </div>

          <div className="cycles-row">
            <span style={{fontSize:11,color:T.textMuted}}>今日</span>
            <div style={{display:"flex",gap:4}}>
              {Array.from({length:Math.max(cycles,4)}).map((_,i)=>(
                <span key={i} className="pom-dot" style={{background:i<cycles?"#e8503a":T.border}} />
              ))}
            </div>
            <span style={{fontSize:12,color:T.textSub,fontWeight:600}}>{cycles} 個番茄</span>
          </div>
        </div>

        {/* ── Right Panel ────────────────────────────────────────────── */}
        <div className="card">
          {/* Tab switcher */}
          <div className="panel-tabs">
            <button className={`panel-tab ${activeTab==="tasks"?"active":""}`} style={activeTab==="tasks"?{borderBottomColor:color,color:T.text}:{}} onClick={()=>setActiveTab("tasks")}>✅ 任務清單</button>
            <button className={`panel-tab ${activeTab==="stats"?"active":""}`} style={activeTab==="stats"?{borderBottomColor:color,color:T.text}:{}} onClick={()=>setActiveTab("stats")}>📊 專注統計</button>
          </div>

          {/* ── Tasks tab ── */}
          {activeTab==="tasks" && (
            <>
              {/* Tag filter */}
              <div className="tag-filter">
                <button className={`tag-filter-btn ${filterTag===null?"active":""}`} style={filterTag===null?{background:color+"22",borderColor:color+"66",color}:{}} onClick={()=>setFilterTag(null)}>全部</button>
                {allTags.filter(t=>tasks.some(task=>!task.done&&(task.tags??[]).includes(t))).map(t=>{
                  const idx=allTags.indexOf(t)%TAG_COLORS.length;
                  const tc=TAG_COLORS[idx];
                  return (
                    <button key={t} className={`tag-filter-btn ${filterTag===t?"active":""}`}
                      style={filterTag===t?{background:tc+"22",borderColor:tc+"66",color:tc}:{}}
                      onClick={()=>setFilterTag(filterTag===t?null:t)}>
                      {t}
                    </button>
                  );
                })}
              </div>

              <div className="panel-header">
                <span className="panel-title">待辦</span>
                <span className="badge">{filteredPending.length}</span>
                <span className="sort-hint">↕ 拖拉排序</span>
              </div>

              <div style={{display:"flex",flexDirection:"column",gap:6}}>
                {filteredPending.map(task=>(
                  <div key={task.id} draggable
                    onDragStart={e=>handleDragStart(e,task.id)} onDragEnter={e=>handleDragEnter(e,task.id)}
                    onDragOver={handleDragOver} onDrop={e=>handleDrop(e,task.id)} onDragEnd={handleDragEnd}
                    className={["task-item",activeTask===task.id?"is-active":"",dragOverId===task.id?"drag-over":"",dragId===task.id?"is-dragging":""].filter(Boolean).join(" ")}
                    onClick={()=>setActiveTask(activeTask===task.id?null:task.id)}>
                    {activeTask===task.id && <div className="task-active-bar" style={{background:color}} />}
                    <span className="drag-handle" onClick={e=>e.stopPropagation()}>⠿</span>
                    <div className={`task-check ${task.done?"done":""}`} onClick={e=>{e.stopPropagation();toggleDone(task.id);}}>
                      {task.done && <span style={{fontSize:9,color:"#fff",fontWeight:700}}>✓</span>}
                    </div>
                    <span className="prio-dot" style={{background:PRIORITY_CONFIG[task.priority].color}} />
                    <div style={{flex:1,minWidth:0}}>
                      <span className="task-text">{task.text}</span>
                      {(task.tags??[]).length>0 && (
                        <div className="task-tags">
                          {(task.tags??[]).map(t=><TagChip key={t} tag={t} allTags={allTags} T={T} />)}
                        </div>
                      )}
                    </div>
                    {task.pomodoros>0 && <span className="pom-count">🍅{task.pomodoros}</span>}
                    <button className="delete-btn" onClick={e=>{e.stopPropagation();deleteTask(task.id);}}>×</button>
                  </div>
                ))}

                {showInput ? (
                  <div className="new-task-form">
                    <input className="new-task-input" placeholder="輸入任務名稱…" value={newTaskText}
                      onChange={e=>setNewTaskText(e.target.value)}
                      onKeyDown={e=>{if(e.key==="Enter")addTask();if(e.key==="Escape")setShowInput(false);}}
                      autoFocus />
                    {/* Priority */}
                    <div style={{display:"flex",gap:5,alignItems:"center"}}>
                      {["high","mid","low"].map(p=>(
                        <button key={p} className="prio-btn" onClick={()=>setNewTaskPrio(p)}
                          style={{background:newTaskPrio===p?PRIORITY_CONFIG[p].bg:"transparent",color:newTaskPrio===p?PRIORITY_CONFIG[p].color:T.textSub,border:`1px solid ${newTaskPrio===p?PRIORITY_CONFIG[p].color+"55":T.border}`}}>
                          {PRIORITY_CONFIG[p].label}優先
                        </button>
                      ))}
                    </div>
                    {/* Tags */}
                    <div className="tag-input-row">
                      {newTaskTags.map(t=><TagChip key={t} tag={t} allTags={allTags} onRemove={()=>setNewTaskTags(prev=>prev.filter(x=>x!==t))} T={T} />)}
                      <input className="tag-mini-input" placeholder="+ 標籤" value={newTagInput}
                        onChange={e=>setNewTagInput(e.target.value)}
                        onKeyDown={e=>{if(e.key==="Enter"||e.key===","){e.preventDefault();addNewTag();}}} />
                      {allTags.filter(t=>!newTaskTags.includes(t)).slice(0,4).map(t=>(
                        <button key={t} className="tag-preset-btn" onClick={()=>{ if(!newTaskTags.includes(t)) setNewTaskTags(p=>[...p,t]); }}>{t}</button>
                      ))}
                    </div>
                    <div style={{display:"flex",gap:6,justifyContent:"flex-end"}}>
                      <button onClick={()=>{setShowInput(false);setNewTaskTags([]);setNewTagInput("");}}
                        style={{background:"none",border:"none",color:T.textSub,cursor:"pointer",fontSize:12,fontFamily:"inherit"}}>取消</button>
                      <button onClick={addTask} style={{background:color,color:"#fff",border:"none",borderRadius:8,padding:"6px 13px",fontSize:12,fontFamily:"inherit",fontWeight:600,cursor:"pointer"}}>新增</button>
                    </div>
                  </div>
                ) : (
                  <button className="add-task-btn" onClick={()=>setShowInput(true)}>＋ 新增任務</button>
                )}
              </div>

              {filteredDone.length>0 && (
                <div className="done-section">
                  <div className="done-title">已完成 ({filteredDone.length})</div>
                  <div style={{display:"flex",flexDirection:"column",gap:6}}>
                    {filteredDone.map(task=>(
                      <div key={task.id} className="task-item" style={{opacity:.48,cursor:"default",background:T.taskDone}}>
                        <span style={{width:17,flexShrink:0}} />
                        <div className="task-check done" onClick={()=>toggleDone(task.id)}>
                          <span style={{fontSize:9,color:"#fff",fontWeight:700}}>✓</span>
                        </div>
                        <span className="prio-dot" style={{background:PRIORITY_CONFIG[task.priority].color}} />
                        <div style={{flex:1,minWidth:0}}>
                          <span className="task-text done">{task.text}</span>
                          {(task.tags??[]).length>0 && <div className="task-tags">{(task.tags??[]).map(t=><TagChip key={t} tag={t} allTags={allTags} T={T} />)}</div>}
                        </div>
                        {task.pomodoros>0 && <span className="pom-count">🍅{task.pomodoros}</span>}
                        <button className="delete-btn" onClick={e=>{e.stopPropagation();deleteTask(task.id);}}>×</button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {/* ── Stats tab ── */}
          {activeTab==="stats" && (
            <>
              <div className="stats-grid">
                <div className="stat-card">
                  <div className="stat-num" style={{color:"#e8503a"}}>{totalToday}</div>
                  <div className="stat-label">今日番茄</div>
                </div>
                <div className="stat-card">
                  <div className="stat-num" style={{color:"#3a9de8"}}>{totalWeek}</div>
                  <div className="stat-label">本週番茄</div>
                </div>
                <div className="stat-card">
                  <div className="stat-num" style={{color:"#2ecc8a"}}>{stats[bestDay]??0}</div>
                  <div className="stat-label">單日最高</div>
                </div>
              </div>

              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:12}}>
                <div className="chart-title">每日番茄數</div>
                <div className="range-tabs">
                  <button className={`range-tab ${statsRange==="week"?"active":""}`} onClick={()=>setStatsRange("week")}>本週</button>
                  <button className={`range-tab ${statsRange==="today"?"active":""}`} onClick={()=>setStatsRange("today")}>今日</button>
                </div>
              </div>

              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={chartData} barSize={statsRange==="today"?60:28} margin={{top:4,right:0,left:-24,bottom:0}}>
                  <XAxis dataKey="day" tick={{fontSize:12,fill:T.textSub}} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{fontSize:11,fill:T.textMuted}} axisLine={false} tickLine={false} />
                  <Tooltip content={<ChartTooltip T={T} />} cursor={{fill:T.bgSubtle}} />
                  <Bar dataKey="count" radius={[6,6,0,0]}>
                    {chartData.map((entry,i)=>(
                      <Cell key={i} fill={entry.date===todayKey()?color:color+"66"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>

              {totalWeek===0 && (
                <div style={{textAlign:"center",padding:"20px 0",color:T.textMuted,fontSize:13}}>
                  還沒有紀錄，開始你的第一個番茄吧 🍅
                </div>
              )}

              {/* Tag breakdown */}
              {tasks.some(t=>t.done&&t.pomodoros>0) && (
                <div style={{marginTop:20,paddingTop:16,borderTop:`1px solid ${T.border}`}}>
                  <div className="chart-title" style={{marginBottom:10}}>各標籤番茄分布</div>
                  {allTags.map(tag=>{
                    const total=tasks.filter(t=>(t.tags??[]).includes(tag)).reduce((s,t)=>s+t.pomodoros,0);
                    if (!total) return null;
                    const idx=allTags.indexOf(tag)%TAG_COLORS.length;
                    const tc=TAG_COLORS[idx];
                    const max=Math.max(...allTags.map(t=>tasks.filter(tk=>(tk.tags??[]).includes(t)).reduce((s,tk)=>s+tk.pomodoros,0)),1);
                    return (
                      <div key={tag} style={{display:"flex",alignItems:"center",gap:10,marginBottom:8}}>
                        <span style={{fontSize:12,color:T.textSub,width:36,flexShrink:0}}>{tag}</span>
                        <div style={{flex:1,height:8,background:T.bgSubtle,borderRadius:999,overflow:"hidden"}}>
                          <div style={{width:`${(total/max)*100}%`,height:"100%",background:tc,borderRadius:999,transition:"width 0.6s ease"}} />
                        </div>
                        <span style={{fontSize:11,color:T.textSub,width:20,textAlign:"right"}}>🍅{total}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="app-footer">React · Recharts · Web Audio API · localStorage · PWA · HTML5 D&amp;D — FocusFlow v4.0</div>
    </div>
  );
}
