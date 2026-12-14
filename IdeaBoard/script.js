
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const board = $("board"), viewport = $("boardViewport"), svg = $("connections");
  const STORAGE_KEY = "ideaboard-v4";
  const LEGACY_KEYS = {notes:"ideaboard-notes",connections:"ideaboard-connections",title:"ideaboard-title",theme:"ideaboard-theme"};
  const STYLE_NAMES = ["sticky","rounded","minimal","glass","checklist","heading","dark","gradient"];
  const STYLE_LABELS = {sticky:"Sticky",rounded:"Rounded",minimal:"Minimal",glass:"Glass",checklist:"Checklist",heading:"Heading",dark:"Dark",gradient:"Gradient"};
  const state = {workspaces:[],activeId:null,zoom:1,connectMode:false,connectFrom:null,roomRef:null,applyingRemote:false,saveTimer:null,presentation:false,focusIndex:0,sprintTimer:null,sprintRemaining:300,sprintTotal:300,sprintRunning:false};
  const uid = () => "item-" + Math.random().toString(36).slice(2,10) + Date.now().toString(36);
  const current = () => state.workspaces.find(w => w.id === state.activeId);
  const defaultWorkspace = () => ({id:uid(),name:"Mein Studienprojekt",items:[],connections:[]});
  const safeParse = (value,fallback) => {try{return JSON.parse(value)||fallback;}catch(_){return fallback;}};

  function migrateLegacy() {
    const oldNotes=safeParse(localStorage.getItem(LEGACY_KEYS.notes),[]);
    const oldConnections=safeParse(localStorage.getItem(LEGACY_KEYS.connections),[]);
    const w=defaultWorkspace();
    w.name=localStorage.getItem(LEGACY_KEYS.title)||"Mein Studienprojekt";
    w.items=oldNotes.map(n=>({id:n.id||uid(),type:"note",x:Number(n.x)||100,y:Number(n.y)||100,heading:"",text:n.text||"",style:"sticky",color:cssColorToHex(n.color)||"#fff1a8",votes:Number(n.votes)||0,status:n.status||"open",checklist:Array.isArray(n.checklist)?n.checklist:[]}));
    w.connections=oldConnections;
    return w;
  }
  function cssColorToHex(color) {
    if(!color)return null;
    if(/^#[0-9a-f]{6}$/i.test(color))return color;
    const m=color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if(!m)return null;
    return "#"+[m[1],m[2],m[3]].map(v=>Number(v).toString(16).padStart(2,"0")).join("");
  }
  function load() {
    const saved=safeParse(localStorage.getItem(STORAGE_KEY),null);
    if(saved&&Array.isArray(saved.workspaces)&&saved.workspaces.length){state.workspaces=saved.workspaces;state.activeId=saved.activeId||saved.workspaces[0].id;}
    else {const w=migrateLegacy();state.workspaces=[w];state.activeId=w.id;}
    if(!current())state.activeId=state.workspaces[0].id;
    renderWorkspaceList();renderBoard();
    const theme=localStorage.getItem("ideaboard-board-theme")||localStorage.getItem(LEGACY_KEYS.theme)||"light";
    $("themeSelect").value=["light","dark","ocean","sunset","lavender"].includes(theme)?theme:"light";
    changeTheme($("themeSelect").value,false);
    persist();
  }
  function persist() {
    if(state.applyingRemote)return;
    try {
      localStorage.setItem(STORAGE_KEY,JSON.stringify({workspaces:state.workspaces,activeId:state.activeId}));
      $("statusText").textContent=state.roomRef?"● Team-Sync aktiv":"● Lokal gespeichert";
    } catch(_) { $("statusText").textContent="Speicher voll – bitte Bilder verkleinern"; }
    if(state.roomRef){clearTimeout(state.saveTimer);state.saveTimer=setTimeout(()=>{const w=current();if(w&&state.roomRef)state.roomRef.set(w).catch(err=>$("statusText").textContent="Sync-Fehler: "+err.message);},350);}
  }
  function renderWorkspaceList() {
    const select=$("workspaceSelect");select.innerHTML="";
    state.workspaces.forEach(w=>{const o=document.createElement("option");o.value=w.id;o.textContent=w.name||"Unbenannt";o.selected=w.id===state.activeId;select.appendChild(o);});
  }
  function setWorkspace(id) {
    if(!state.workspaces.some(w=>w.id===id))return;
    state.activeId=id;state.connectMode=false;state.connectFrom=null;
    $("connectBtn").classList.remove("active");renderWorkspaceList();renderBoard();persist();
  }
  function renderBoard() {
    board.querySelectorAll(".board-item").forEach(el=>{if(el._sizeObserver)el._sizeObserver.disconnect();el.remove();});
    svg.querySelectorAll(".connection-line").forEach(el=>el.remove());
    const w=current();if(!w)return;w.items||=[];w.connections||=[];
    $("boardTitle").value=w.name||"";$("emptyHint").style.display=w.items.length?"none":"block";if($("boardSearch"))$("boardSearch").value="";
    w.items.forEach(item=>createElement(item,false));drawConnections();updateDashboard();
  }
  function watchSize(el,item) {
    if(!("ResizeObserver" in window))return;
    let lastW=item.width||0,lastH=item.height||0;
    const observer=new ResizeObserver(entries=>{
      const r=entries[0].contentRect,width=Math.round(r.width),height=Math.round(r.height);
      if(Math.abs(width-lastW)>2||Math.abs(height-lastH)>2){lastW=width;lastH=height;item.width=width;item.height=height;persist();}
    });
    observer.observe(el);el._sizeObserver=observer;
  }
  function updateNoteStyle(el,item,style) {
    item.style=STYLE_NAMES.includes(style)?style:"sticky";
    el.classList.remove(...STYLE_NAMES.map(s=>"style-"+s));el.classList.add("style-"+item.style);
    el.querySelector(".style-select").value=item.style;
    el.querySelector(".note-design-indicator").textContent=STYLE_LABELS[item.style];
    el.querySelector(".note-checklist").hidden=item.style!=="checklist";
    el.style.setProperty("--note-color",item.color||"#fff1a8");
    el.style.background=item.style==="sticky"?(item.color||"#fff1a8"):"";
  }
  function renderChecklist(el,item) {
    const list=el.querySelector(".note-checklist");
    list.querySelectorAll("label").forEach(n=>n.remove());
    (item.checklist||[]).forEach((entry,index)=>{
      const label=document.createElement("label");if(entry.done)label.classList.add("checked");
      const checkbox=document.createElement("input");checkbox.type="checkbox";checkbox.checked=!!entry.done;
      const span=document.createElement("span");span.textContent=entry.text||"Neuer Punkt";
      checkbox.addEventListener("change",()=>{item.checklist[index].done=checkbox.checked;label.classList.toggle("checked",checkbox.checked);persist();});
      label.append(checkbox,span);list.insertBefore(label,list.querySelector(".add-check-item"));
    });
  }
  function createElement(item,save=true) {
    let el;
    if(item.type==="note") {
      el=$("noteTemplate").content.firstElementChild.cloneNode(true);
      item.style=STYLE_NAMES.includes(item.style)?item.style:"sticky";item.votes=Number(item.votes)||0;item.status=item.status||"open";item.checklist=Array.isArray(item.checklist)?item.checklist:[];
      el.querySelector(".note-heading").value=item.heading||"";el.querySelector(".note-body").value=item.text||"";
      el.querySelector(".color-input").value=item.color||"#fff1a8";el.querySelector(".vote-count").textContent=item.votes;
      el.querySelector(".task-status").value=item.status;el.classList.toggle("task-done",item.status==="done");
      updateNoteStyle(el,item,item.style);renderChecklist(el,item);
      el.querySelector(".note-heading").addEventListener("input",e=>{item.heading=e.target.value;persist();});
      el.querySelector(".note-body").addEventListener("input",e=>{item.text=e.target.value;persist();});
      el.querySelector(".style-select").addEventListener("change",e=>{updateNoteStyle(el,item,e.target.value);persist();});
      el.querySelector(".item-menu").addEventListener("click",()=>{const editor=el.querySelector(".note-editor");editor.classList.toggle("editor-open");el.classList.toggle("editor-open");});
      el.querySelector(".color-input").addEventListener("input",e=>{item.color=e.target.value;el.style.setProperty("--note-color",item.color);if(item.style==="sticky")el.style.background=item.color;persist();});
      el.querySelector(".vote-button").addEventListener("click",()=>{item.votes=(Number(item.votes)||0)+1;el.querySelector(".vote-count").textContent=item.votes;el.querySelector(".vote-button").classList.add("voted");persist();});
      el.querySelector(".task-status").addEventListener("change",e=>{item.status=e.target.value;el.classList.toggle("task-done",item.status==="done");updateDashboard();persist();if(item.status==="done"&&current().items.filter(x=>x.type==="note").length&&current().items.filter(x=>x.type==="note").every(x=>x.status==="done"))celebrate();});
      el.querySelector(".add-check-item").addEventListener("click",()=>{const text=prompt("Was soll auf der Checkliste stehen?","Neuer Punkt");if(text&&text.trim()){item.checklist.push({text:text.trim(),done:false});renderChecklist(el,item);persist();}});
    } else if(item.type==="shape") {
      el=$("shapeTemplate").content.firstElementChild.cloneNode(true);
      el.classList.add("shape-"+(item.shape||"rect"));el.querySelector(".shape-text").value=item.text||"";
      el.querySelector(".shape-text").addEventListener("input",e=>{item.text=e.target.value;persist();});
    } else if(item.type==="image") {
      el=$("imageTemplate").content.firstElementChild.cloneNode(true);
      el.querySelector(".board-image").src=item.src;el.querySelector(".image-caption").value=item.caption||"";
      el.querySelector(".image-caption").addEventListener("input",e=>{item.caption=e.target.value;persist();});
    } else return;

    el.dataset.id=item.id;el.style.left=(Number(item.x)||0)+"px";el.style.top=(Number(item.y)||0)+"px";
    if(item.width)el.style.width=item.width+"px";if(item.height)el.style.height=item.height+"px";
    el.addEventListener("pointerdown",e=>{
      if(state.connectMode){if(e.target.closest("input,textarea,select,button"))return;e.stopPropagation();chooseConnection(item.id);return;}
      if(e.target.closest("input,textarea,select,button"))return;selectItem(el);
    });
    const handle=el.querySelector(".drag-handle");
    if(handle)handle.addEventListener("pointerdown",e=>{if(e.target.closest("input,textarea,select,button"))return;startDrag(e,el,item);});
    if(item.type==="shape")el.querySelector(".shape-inner").addEventListener("pointerdown",e=>{if(e.target.closest("textarea"))return;startDrag(e,el,item);});
    el.querySelectorAll(".delete-item").forEach(btn=>btn.addEventListener("click",()=>{
      const w=current();w.items=w.items.filter(x=>x.id!==item.id);w.connections=w.connections.filter(c=>c.from!==item.id&&c.to!==item.id);
      if(el._sizeObserver)el._sizeObserver.disconnect();el.remove();drawConnections();updateEmpty();persist();
    }));
    board.appendChild(el);watchSize(el,item);
    if(save){current().items.push(item);updateEmpty();persist();}
    return el;
  }
  function selectItem(el) {
    board.querySelectorAll(".board-item.selected").forEach(x=>x.classList.remove("selected"));el.classList.add("selected");
  }
  function startDrag(e,el,item) {
    if(e.button!==0||state.connectMode||state.presentation||e.target.closest("input,textarea,select,button"))return;
    e.preventDefault();e.stopPropagation();selectItem(el);
    const sx=e.clientX,sy=e.clientY,ox=item.x||0,oy=item.y||0;
    const move=ev=>{item.x=Math.max(0,ox+(ev.clientX-sx)/state.zoom);item.y=Math.max(0,oy+(ev.clientY-sy)/state.zoom);el.style.left=item.x+"px";el.style.top=item.y+"px";drawConnections();};
    const up=()=>{window.removeEventListener("pointermove",move);window.removeEventListener("pointerup",up);persist();};
    window.addEventListener("pointermove",move);window.addEventListener("pointerup",up);
  }
  function updateDashboard() {
    const items=current()?.items||[];
    const notes=items.filter(item=>item.type==="note");
    const count=items.length,done=notes.filter(item=>item.status==="done").length;
    const working=notes.filter(item=>item.status==="progress").length;
    const open=Math.max(0,notes.length-done-working);
    const percent=notes.length?Math.round(done/notes.length*100):0;
    if($("noteCount"))$("noteCount").textContent=count;
    if($("progressFill"))$("progressFill").style.width=percent+"%";
    if($("progressPercent"))$("progressPercent").textContent=percent+"%";
    if($("doneCount"))$("doneCount").textContent=done;
    if($("taskCount"))$("taskCount").textContent=notes.length;
    if($("openCount"))$("openCount").textContent=open;
    if($("workingCount"))$("workingCount").textContent=working;
    if($("doneMiniCount"))$("doneMiniCount").textContent=done;
    if($("progressCaption"))$("progressCaption").textContent=notes.length?(percent===100?"Alles geschafft – richtig stark!":percent>=60?"Du bist auf einem richtig guten Weg.":"Schritt für Schritt wird daraus etwas Großes."):"Erstelle Notizen und verfolge hier deinen Fortschritt.";
    const bar=document.querySelector(".progress-track");if(bar)bar.setAttribute("aria-valuenow",String(percent));
  }
  function updateEmpty() {$("emptyHint").style.display=current().items.length?"none":"block";updateDashboard();}
  function boardPosition(x=180,y=150) {return{x:viewport.scrollLeft/state.zoom+x,y:viewport.scrollTop/state.zoom+y};}
  function addNote() {
    const p=boardPosition();
    const item={id:uid(),type:"note",...p,heading:"Neue Idee",text:"",style:"sticky",color:"#fff1a8",votes:0,status:"open",checklist:[]};
    const el=createElement(item,true);el.querySelector(".note-heading").focus();
    el.querySelector(".note-editor").classList.add("editor-open");el.classList.add("editor-open");
  }
  function drawConnections() {
    svg.querySelectorAll(".connection-line").forEach(el=>el.remove());
    const w=current();if(!w)return;
    (w.connections||[]).forEach(c=>{
      const a=w.items.find(i=>i.id===c.from),b=w.items.find(i=>i.id===c.to);if(!a||!b)return;
      const ax=(a.x||0)+(a.width||220)/2,ay=(a.y||0)+(a.height||180)/2;
      const bx=(b.x||0)+(b.width||220)/2,by=(b.y||0)+(b.height||180)/2,mid=(ax+bx)/2;
      const path=document.createElementNS("http://www.w3.org/2000/svg","path");
      path.setAttribute("d",`M ${ax} ${ay} C ${mid} ${ay}, ${mid} ${by}, ${bx} ${by}`);
      path.setAttribute("class","connection-line conn-"+(c.style||"arrow"));
      if(c.style==="arrow"||!c.style)path.setAttribute("marker-end","url(#arrowhead)");
      if(c.style==="double"){path.setAttribute("marker-start","url(#arrowstart)");path.setAttribute("marker-end","url(#arrowhead)");}
      svg.appendChild(path);
    });
  }
  function chooseConnection(id) {
    if(!state.connectFrom){state.connectFrom=id;$("statusText").textContent="● Jetzt Zielelement anklicken";return;}
    if(state.connectFrom!==id){current().connections.push({from:state.connectFrom,to:id,style:$("connectionStyle").value});drawConnections();persist();}
    state.connectFrom=null;state.connectMode=false;$("connectBtn").classList.remove("active");$("connectionHint").classList.remove("visible");
  }
  function addMindmap() {
    const p=boardPosition(520,360),cx=p.x,cy=p.y,w=current();
    const center={id:uid(),type:"note",x:cx,y:cy,heading:"Zentrales Thema",text:"Worum geht es?",style:"gradient",color:"#d9d6ff",votes:0,status:"open",checklist:[]};
    const branches=[{x:cx-360,y:cy-190,heading:"Idee 1",text:"Erster Gedanke"},{x:cx+360,y:cy-190,heading:"Idee 2",text:"Zweiter Gedanke"},{x:cx-360,y:cy+220,heading:"Idee 3",text:"Dritter Gedanke"},{x:cx+360,y:cy+220,heading:"Idee 4",text:"Vierter Gedanke"}].map((b,i)=>({id:uid(),type:"note",...b,style:"rounded",color:["#ffffff","#ffffff","#ffffff","#ffffff"][i],votes:0,status:"open",checklist:[]}));
    [center,...branches].forEach(i=>createElement(i,true));
    branches.forEach(i=>w.connections.push({from:center.id,to:i.id,style:"arrow"}));
    drawConnections();persist();
  }
  function getFocusNotes() { return (current()?.items||[]).filter(item=>item.type==="note"); }
  function renderFocus() {
    const notes=getFocusNotes();
    if(!notes.length){$("focusHeading").textContent="Noch keine Notizen";$("focusText").textContent="Erstelle zuerst eine Notiz – dann kannst du sie hier ganz in Ruhe ansehen.";$("focusCounter").textContent="0 / 0";$("focusStatus").textContent="Keine Notizen";$("focusVotes").textContent="♡ 0 Stimmen";$("focusPrev").disabled=$("focusNext").disabled=true;return;}
    state.focusIndex=(state.focusIndex+notes.length)%notes.length;
    const item=notes[state.focusIndex];
    $("focusHeading").textContent=item.heading||"Idee ohne Titel";
    $("focusText").textContent=item.text||"Für diese Idee gibt es noch keine Beschreibung.";
    $("focusCounter").textContent=(state.focusIndex+1)+" / "+notes.length;
    $("focusStatus").textContent=item.status==="done"?"✓ Erledigt":item.status==="progress"?"◷ In Arbeit":"○ Offen";
    $("focusVotes").textContent="♡ "+(Number(item.votes)||0)+" Stimmen";
    $("focusPrev").disabled=notes.length<2;$("focusNext").disabled=notes.length<2;
  }
  function openFocus() {state.focusIndex=0;renderFocus();$("focusOverlay").hidden=false;document.body.classList.add("focus-open");}
  function closeFocus() {$("focusOverlay").hidden=true;document.body.classList.remove("focus-open");}
  function moveFocus(direction) {const notes=getFocusNotes();if(!notes.length)return;state.focusIndex=(state.focusIndex+direction+notes.length)%notes.length;renderFocus();}
  function createRandomIdea() {
    const prompts=[
      ["Was wäre, wenn …?","Denke eine mutige Möglichkeit zu deinem Thema weiter. Was könnte ganz anders funktionieren?"],
      ["Die verrückte Lösung","Sammle eine ungewöhnliche Lösung, die auf den ersten Blick unmöglich klingt."],
      ["Aus Sicht der Nutzer","Was würde eine Person brauchen, die dein Ergebnis später wirklich nutzt?"],
      ["Kleiner nächster Schritt","Was kannst du in den nächsten 15 Minuten konkret ausprobieren?"],
      ["Das haben wir übersehen","Welche Frage oder Perspektive fehlt bisher auf deinem Board?"],
      ["Mach es einfacher","Wie lässt sich deine Idee mit weniger Aufwand verständlich umsetzen?"]
    ];
    const promptIdea=prompts[Math.floor(Math.random()*prompts.length)];
    const p=boardPosition();const item={id:uid(),type:"note",...p,heading:promptIdea[0],text:promptIdea[1],style:"gradient",color:"#d9d6ff",votes:0,status:"open",checklist:[]};
    const el=createElement(item,true);el.querySelector(".note-editor").classList.add("editor-open");el.classList.add("editor-open");el.querySelector(".note-heading").focus();
  }

  const sprintPrompts=[
    "Denk an eine Lösung, die niemand erwarten würde.",
    "Wie würdest du dein Projekt lösen, wenn du nur 3 Dinge benutzen dürftest?",
    "Was wäre die mutigste Version deiner Idee?",
    "Wie könnte ein Kind dein Projekt in 30 Sekunden verstehen?",
    "Welche nervige Alltagssituation könntest du komplett neu denken?",
    "Was würdest du ausprobieren, wenn Scheitern unmöglich wäre?",
    "Verbinde zwei völlig unterschiedliche Dinge zu einer neuen Idee.",
    "Wie wird aus deinem Projekt etwas, über das Menschen freiwillig sprechen?"
  ];
  function formatSprintTime(seconds) {const mins=Math.floor(seconds/60).toString().padStart(2,"0");const secs=(seconds%60).toString().padStart(2,"0");return mins+":"+secs;}
  function updateSprintDisplay() {
    $("sprintClock").textContent=formatSprintTime(state.sprintRemaining);
    $("sprintClockProgress").style.width=(state.sprintTotal?state.sprintRemaining/state.sprintTotal*100:0)+"%";
    $("sprintStart").textContent=state.sprintRunning?"Ⅱ Pause":state.sprintRemaining===0?"↻ Nochmal starten":"▶ Sprint starten";
    $("sprintDuration").disabled=state.sprintRunning;
  }
  function setSprintPrompt() {const currentPrompt=$("sprintPrompt").textContent;let choices=sprintPrompts.filter(prompt=>prompt!==currentPrompt);$("sprintPrompt").textContent=choices[Math.floor(Math.random()*choices.length)];}
  function stopSprintTimer() {if(state.sprintTimer){clearInterval(state.sprintTimer);state.sprintTimer=null;}state.sprintRunning=false;updateSprintDisplay();}
  function resetSprint() {stopSprintTimer();state.sprintTotal=Number($("sprintDuration").value)||300;state.sprintRemaining=state.sprintTotal;$("sprintStatus").textContent="Bereit? Deine Zeit beginnt, wenn du startest.";updateSprintDisplay();}
  function finishSprint() {stopSprintTimer();state.sprintRemaining=0;updateSprintDisplay();$("sprintStatus").textContent="Zeit ist um! Stark gemacht – halte deinen besten Gedanken fest.";celebrate();}
  function startSprint() {
    if(state.sprintRunning){stopSprintTimer();$("sprintStatus").textContent="Kurze Pause. Du kannst jederzeit weitermachen.";return;}
    if(state.sprintRemaining<=0){state.sprintTotal=Number($("sprintDuration").value)||300;state.sprintRemaining=state.sprintTotal;}
    state.sprintRunning=true;updateSprintDisplay();$("sprintStatus").textContent="Fokus an. Schreib alles auf – auch verrückte Ideen.";
    state.sprintTimer=setInterval(()=>{state.sprintRemaining=Math.max(0,state.sprintRemaining-1);updateSprintDisplay();if(state.sprintRemaining<=0)finishSprint();},1000);
  }
  function openSprint() {resetSprint();$("sprintIdeaInput").value="";$("sprintOverlay").hidden=false;document.body.classList.add("sprint-open");}
  function closeSprint() {stopSprintTimer();$("sprintOverlay").hidden=true;document.body.classList.remove("sprint-open");}
  function saveSprintIdea() {
    const text=$("sprintIdeaInput").value.trim();
    if(!text){$("sprintIdeaInput").focus();$("sprintStatus").textContent="Schreib zuerst einen Gedanken auf, den du behalten möchtest.";return;}
    const p=boardPosition();const item={id:uid(),type:"note",...p,heading:"Sprint-Idee: "+$("sprintPrompt").textContent.slice(0,42),text,style:"gradient",color:"#d9d6ff",votes:0,status:"open",checklist:[]};
    const el=createElement(item,true);el.querySelector(".note-editor").classList.add("editor-open");el.classList.add("editor-open");closeSprint();el.scrollIntoView({behavior:"smooth",block:"nearest",inline:"nearest"});
  }

  function celebrate() {
    const layer=$("confettiLayer");if(!layer)return;
    layer.innerHTML="";
    const symbols=["✦","✧","●","◆","✳"];
    for(let i=0;i<42;i++){const piece=document.createElement("span");piece.className="confetti-piece";piece.textContent=symbols[i%symbols.length];piece.style.left=Math.random()*100+"%";piece.style.animationDelay=Math.random()*.55+"s";piece.style.setProperty("--drift",(Math.random()*180-90)+"px");layer.appendChild(piece);}
    layer.classList.add("active");setTimeout(()=>{layer.classList.remove("active");layer.innerHTML="";},2600);
  }
  function filterBoard(query) {
    const term=query.trim().toLocaleLowerCase("de");
    board.querySelectorAll(".board-item").forEach(el=>{
      const item=current().items.find(x=>x.id===el.dataset.id);if(!item)return;
      const haystack=[item.heading,item.text,item.caption].join(" ").toLocaleLowerCase("de");
      el.classList.toggle("search-dimmed",!!term&&!haystack.includes(term));
    });
  }

  function closeIntro(remember=true) {
    const intro=$("welcomeIntro");if(!intro)return;
    intro.classList.add("intro-leaving");document.body.classList.remove("intro-open");
    if(remember){try{localStorage.setItem("ideaboard-intro-seen","1");}catch(_){}}
    setTimeout(()=>{intro.hidden=true;intro.classList.remove("intro-leaving");},680);
  }
  function openIntro() {
    const intro=$("welcomeIntro");if(!intro)return;
    intro.hidden=false;intro.classList.remove("intro-leaving");document.body.classList.add("intro-open");
  }

  function setZoom(value) {
    state.zoom=Math.max(.35,Math.min(1.8,value));board.style.transform=`scale(${state.zoom})`;
    $("zoomLabel").textContent=Math.round(state.zoom*100)+"%";$("zoomBadge").textContent=Math.round(state.zoom*100)+"%";
  }
  function changeTheme(theme,save=true) {
    document.body.dataset.theme=theme;
    if(save){localStorage.setItem("ideaboard-board-theme",theme);localStorage.setItem("ideaboard-theme",theme);}
  }
  function compressImage(file) {
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onerror=reject;
      reader.onload=()=>{
        const img=new Image();img.onerror=reject;
        img.onload=()=>{
          const max=1500,scale=Math.min(1,max/Math.max(img.width,img.height));
          const canvas=document.createElement("canvas");
          canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
          canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
          resolve(canvas.toDataURL("image/jpeg",.78));
        };
        img.src=reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  async function uploadImage(file) {
    if(!file||!file.type.startsWith("image/"))return;
    try{const src=await compressImage(file),p=boardPosition(200,160);createElement({id:uid(),type:"image",...p,src,caption:file.name||"Eingefügtes Bild"},true);}
    catch(_){alert("Das Bild konnte nicht geladen werden.");}
  }
  function newWorkspace() {
    const name=prompt("Wie soll der neue Arbeitsbereich heißen?","Neuer Arbeitsbereich");if(name===null)return;
    const w=defaultWorkspace();w.name=name.trim()||"Neuer Arbeitsbereich";state.workspaces.push(w);state.activeId=w.id;
    renderWorkspaceList();renderBoard();persist();
  }
  function setPresentation(active) {
    state.presentation=active;document.body.classList.toggle("presentation-mode",active);
    if(active){state.connectMode=false;state.connectFrom=null;$("connectBtn").classList.remove("active");$("connectionHint").classList.remove("visible");}
    $("presentationBtn").textContent=active?"⏹ Präsentation":"▶ Präsentieren";
  }
  function connectTeam() {
    const msg=$("teamMessage");msg.textContent="";
    if(!window.firebase||!firebase.database){msg.textContent="Firebase konnte nicht geladen werden. Prüfe deine Internetverbindung.";return;}
    let config,room=$("teamRoom").value.trim();
    try{config=JSON.parse($("firebaseConfig").value);}catch(_){msg.textContent="Die Firebase-Konfiguration ist kein gültiges JSON.";return;}
    if(!config.databaseURL||!config.apiKey){msg.textContent="Bitte apiKey und databaseURL eintragen.";return;}
    if(!room){msg.textContent="Bitte eine gemeinsame Board-ID eingeben.";return;}
    try{
      if(!firebase.apps.length)firebase.initializeApp(config);
      if(state.roomRef)state.roomRef.off();
      state.roomRef=firebase.database().ref("ideaboard-rooms/"+room);
      state.roomRef.once("value").then(snapshot=>{
        if(snapshot.exists()){
          const remote=snapshot.val();
          if(remote&&Array.isArray(remote.items)){
            state.applyingRemote=true;const idx=state.workspaces.findIndex(w=>w.id===state.activeId);
            remote.id=current().id;remote.name=remote.name||current().name;state.workspaces[idx]=remote;
            renderBoard();state.applyingRemote=false;
          }
        } else state.roomRef.set(current());
        state.roomRef.on("value",snap=>{
          const remote=snap.val();if(!remote||!Array.isArray(remote.items))return;
          if(JSON.stringify(remote)===JSON.stringify(current()))return;
          state.applyingRemote=true;const idx=state.workspaces.findIndex(w=>w.id===state.activeId);
          remote.id=current().id;state.workspaces[idx]=remote;renderBoard();state.applyingRemote=false;
          $("statusText").textContent="● Team-Sync aktiv";
        });
        msg.textContent="Verbunden! Nutze dieselbe Board-ID auf den anderen Geräten.";
        $("statusText").textContent="● Team-Sync aktiv";
      }).catch(err=>{msg.textContent="Verbindung fehlgeschlagen: "+err.message;state.roomRef=null;});
    } catch(e){msg.textContent="Firebase-Fehler: "+e.message;state.roomRef=null;}
  }
  function disconnectTeam() {
    if(state.roomRef)state.roomRef.off();state.roomRef=null;
    $("teamMessage").textContent="Team-Modus getrennt. Lokale Kopie bleibt erhalten.";
    $("statusText").textContent="● Lokal gespeichert";
  }

  $("enterBoardBtn").addEventListener("click",()=>closeIntro());
  $("skipIntroBtn").addEventListener("click",()=>closeIntro());
  $("introQuickNoteBtn").addEventListener("click",()=>{closeIntro();setTimeout(addNote,180);});
  $("replayIntroBtn").addEventListener("click",()=>{document.querySelector(".more-menu")?.removeAttribute("open");openIntro();});
  $("addNoteBtn").addEventListener("click",addNote);
  $("focusBtn").addEventListener("click",openFocus);
  $("sprintBtn").addEventListener("click",openSprint);
  $("sprintClose").addEventListener("click",closeSprint);
  $("sprintStart").addEventListener("click",startSprint);
  $("sprintReset").addEventListener("click",resetSprint);
  $("sprintDuration").addEventListener("change",resetSprint);
  $("newSprintPrompt").addEventListener("click",setSprintPrompt);
  $("saveSprintIdea").addEventListener("click",saveSprintIdea);
  $("focusMenuBtn").addEventListener("click",()=>{document.querySelector(".more-menu")?.removeAttribute("open");openFocus();});
  $("focusClose").addEventListener("click",closeFocus);
  $("focusPrev").addEventListener("click",()=>moveFocus(-1));
  $("focusNext").addEventListener("click",()=>moveFocus(1));
  $("randomIdeaBtn").addEventListener("click",createRandomIdea);
  $("celebrateBtn").addEventListener("click",celebrate);
  $("boardSearch").addEventListener("input",e=>filterBoard(e.target.value));
  $("emptyAddBtn").addEventListener("click",addNote);
  document.querySelectorAll("[data-close]").forEach(btn=>btn.addEventListener("click",()=>$(btn.dataset.close).close()));
  $("addImageBtn").addEventListener("click",()=>$("imageInput").click());
  $("imageInput").addEventListener("change",e=>{uploadImage(e.target.files[0]);e.target.value="";});
  $("connectBtn").addEventListener("click",()=>{
    state.connectMode=!state.connectMode;state.connectFrom=null;
    $("connectBtn").classList.toggle("active",state.connectMode);
    $("connectionHint").classList.toggle("visible",state.connectMode);
    $("statusText").textContent=state.connectMode?"● Erstes Element anklicken":"● Verbindungsmodus beendet";
  });
  $("mindmapBtn").addEventListener("click",addMindmap);
  $("zoomInBtn").addEventListener("click",()=>setZoom(state.zoom+.1));
  $("zoomOutBtn").addEventListener("click",()=>setZoom(state.zoom-.1));
  $("resetViewBtn").addEventListener("click",()=>{setZoom(1);viewport.scrollTo({left:0,top:0,behavior:"smooth"});});
  $("newWorkspaceBtn").addEventListener("click",newWorkspace);
  $("workspaceSelect").addEventListener("change",e=>setWorkspace(e.target.value));
  $("boardTitle").addEventListener("input",e=>{current().name=e.target.value;renderWorkspaceList();persist();});
  $("themeSelect").addEventListener("change",e=>changeTheme(e.target.value));
  $("exportBtn").addEventListener("click",()=>window.print());
  $("teamBtn").addEventListener("click",()=>$("teamDialog").showModal());
  $("connectTeamBtn").addEventListener("click",connectTeam);
  $("disconnectTeamBtn").addEventListener("click",disconnectTeam);
  $("presentationBtn").addEventListener("click",()=>setPresentation(!state.presentation));
  $("presentationExit").addEventListener("click",()=>setPresentation(false));
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&state.presentation)setPresentation(false);
    if(e.key==="Escape"&&!$("focusOverlay").hidden)closeFocus();
    if(e.key==="Escape"&&!$("sprintOverlay").hidden)closeSprint();
    if(!$("focusOverlay").hidden&&e.key==="ArrowRight")moveFocus(1);
    if(!$("focusOverlay").hidden&&e.key==="ArrowLeft")moveFocus(-1);
    if((e.key==="Delete"||e.key==="Backspace")&&!e.target.closest("input,textarea,select")&&!state.presentation){
      const selected=board.querySelector(".board-item.selected");if(selected)selected.querySelector(".delete-item")?.click();
    }
  });
  $("clearBoardBtn").addEventListener("click",()=>{
    if(!confirm("Möchtest du wirklich alle Elemente in diesem Arbeitsbereich löschen?"))return;
    current().items=[];current().connections=[];renderBoard();persist();
  });
  viewport.addEventListener("click",e=>{
    if(e.target===viewport||e.target===board)board.querySelectorAll(".board-item.selected").forEach(x=>x.classList.remove("selected"));
  });
  document.addEventListener("paste",e=>{
    if(e.target.closest("input,textarea"))return;
    const items=e.clipboardData&&e.clipboardData.items;if(!items)return;
    for(const clipboardItem of items){
      if(clipboardItem.type&&clipboardItem.type.startsWith("image/")){
        const file=clipboardItem.getAsFile();if(file){e.preventDefault();uploadImage(file);}return;
      }
    }
  });
  window.addEventListener("beforeunload",persist);
  load();setZoom(1);
  try{if(localStorage.getItem("ideaboard-intro-seen")==="1")$("welcomeIntro").hidden=true;else document.body.classList.add("intro-open");}catch(_){document.body.classList.add("intro-open");}
})();
