(() => {
  'use strict';
  const pendingId='new';
  const drafts=new Map(), saved=new Map();
  let settings,dialog,active=null,epoch=0,reading=false,saving=false;
  const by=key=>dialog.querySelector('[data-script-'+key+']');
  const count=text=>[...text].length;
  const path=id=>'/api/projects/'+encodeURIComponent(id)+'/script';
  const key=(id,kind)=>'xiaxia-script-v1:'+location.pathname.replace(/\/index\.html$/,'/')+':'+kind+':'+id;
  function draft(id){
    if(!drafts.has(id)){try{const item=JSON.parse(sessionStorage.getItem(key(id,'draft'))); if(item && typeof item.text==='string' && typeof item.name==='string')drafts.set(id,item);}catch{}}
    return drafts.get(id);
  }
  function remember(id,value){
    if(value)drafts.set(id,value);else drafts.delete(id);
    try {if(value)sessionStorage.setItem(key(id,'draft'),JSON.stringify(value));else sessionStorage.removeItem(key(id,'draft'));}catch{}
  }
  function updateLinks(){
    for(const row of document.querySelectorAll('[data-script-entry]')){
      const id=row.dataset.scriptEntry,item=draft(id)||saved.get(id),label=row.querySelector('[data-script-label]');
      if(label)label.textContent=item?item.name+(draft(id)?' · 草稿':' · 已保存'):'TXT、MD 或 DOCX';
    }
  }
  function entry(id){
    if(!id || !/^[a-zA-Z0-9_-]+$/.test(id))return '';
    return `<div class="script-entry" data-script-entry="${id}"><div><strong>项目原稿</strong><small data-script-label>TXT、MD 或 DOCX</small></div><button type="button" class="button-secondary" data-script-open="${id}">导入 / 编辑剧本</button></div>`;
  }
  function setNotice(message,error=false){by('status').textContent=message;by('status').classList.toggle('script-error',error);}
  function updateCount(){by('count').textContent=count(by('text').value).toLocaleString()+' / 48,000 字';}
  function refreshFields(item){by('name').value=item?.name||'';by('text').value=item?.text||'';updateCount();}
  function storeCurrent(){
    const existing=draft(active);remember(active,{name:by('name').value,text:by('text').value,revision:existing?.revision??saved.get(active)?.revision??0});updateLinks();updateCount();
  }
  function valid(item){
    const name=item.name.trim() || '未命名原稿'; if(count(name)>180)throw new Error('文稿名称最多 180 字。');
    return {name,text:window.StudioScriptFile.validate(item.text),expectedRevision:item.revision??0};
  }
  async function load(id){
    if(settings.publicOnly)return JSON.parse(localStorage.getItem(key(id,'saved'))||'null');
    return (await settings.request(path(id))).script;
  }
  async function save(id){
    const item=draft(id);if(!item)return saved.get(id);
    const payload=valid(item); let result;
    if(settings.publicOnly){
      const previous=await load(id);
      if(previous && (previous.name!==payload.name || previous.text!==payload.text) && previous.revision!==payload.expectedRevision)throw new Error('原稿已在其他页面更新，请对照已保存版本。');
      result={name:payload.name,text:payload.text,revision:(previous?.revision||0)+1,projectId:id};
      try{localStorage.setItem(key(id,'saved'),JSON.stringify(result));}catch{throw new Error('浏览器存储不可写或空间不足，草稿仍在当前页面。');}
    }else{
      await settings.ensureSaved();result=(await settings.request(path(id),payload)).script;
    }
    if(!result || typeof result.revision!=='number')throw new Error('未收到保存回执，草稿仍在本页。');
    saved.set(id,result);
    const latest=draft(id);
    if(latest && (latest.name!==item.name || latest.text!==item.text)){
      remember(id,{...latest,revision:result.revision});updateLinks();throw new Error('保存期间原稿又有修改，请保存最新草稿。');
    }
    remember(id,null);updateLinks();return result;
  }
  function lock(value){by('editor').disabled=value;by('save').disabled=value;by('close').disabled=value;}
  function build(){
    dialog=document.createElement('dialog');dialog.className='studio-script-dialog';dialog.setAttribute('aria-labelledby','script-editor-title');
    dialog.innerHTML=`<header><div><h2 id="script-editor-title">项目原稿</h2><p data-script-scope></p></div><button type="button" class="button-secondary" data-script-close>关闭</button></header><fieldset data-script-editor><label class="script-file-label">选择文件<input type="file" data-script-file accept=".txt,.md,.docx"></label><small>UTF-8 TXT、Markdown 或 Word DOCX，最大 8 MB。也可以直接粘贴正文。</small><label>文稿名称<input data-script-name class="field" placeholder="输入文稿名称" autocomplete="off"></label><label>正文<textarea data-script-text class="textarea" rows="13" placeholder="粘贴或导入剧本，可在这里继续修改。"></textarea></label><span data-script-count></span><button type="button" class="button-secondary" data-script-discard>撤销未保存的编辑</button></fieldset><details data-script-conflict hidden><summary>对照当前已保存的版本</summary><pre data-script-remote></pre><button type="button" class="button-secondary" data-script-rebase>保留我的编辑，以此版本重新保存</button></details><footer><p role="status" data-script-status></p><button class="button-primary" type="button" data-script-save>保存原稿</button></footer>`;
    document.body.append(dialog);
    by('discard').addEventListener('click',()=>{remember(active,null);refreshFields(saved.get(active));updateLinks();by('conflict').hidden=true;setNotice('已撤销草稿。');});
    by('close').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('cancel',e=>{if(saving||reading)e.preventDefault();});
    dialog.addEventListener('close',()=>{active=null;epoch++;});
    for(const field of [by('name'),by('text')])field.addEventListener('input',()=>{storeCurrent();setNotice('已修改，等待保存。');});
    by('file').addEventListener('change',async()=>{
      const file=by('file').files[0];if(!file)return;const token=epoch;reading=true;lock(true);setNotice('正在读取文件…');
      try{const text=await window.StudioScriptFile.read(file);if(token!==epoch)return;by('text').value=text;by('name').value=file.name;storeCurrent();setNotice('文件已读取，可以编辑正文并保存。');}
      catch(e){if(token===epoch)setNotice(e.message,true);}finally{if(token===epoch){reading=false;lock(false);by('file').value='';}}
    });
    by('save').addEventListener('click',async()=>{
      const id=active;storeCurrent();saving=true;lock(true);
      try{const item=draft(id);valid(item);if(id===pendingId){setNotice('已加入新项目草稿，创建项目时保存原稿。');dialog.close();}else{const result=await save(id);setNotice((settings.publicOnly?'已保存在此浏览器':'已保存到本机项目')+' · 第 '+result.revision+' 版');by('conflict').hidden=true;}}
      catch(e){setNotice(e.message,true);if(id!==pendingId){try{const remote=await load(id);if(remote && remote.revision!==(draft(id)?.revision||0)){saved.set(id,remote);by('conflict').hidden=false;by('remote').textContent=remote.name+'\n\n'+remote.text;}}catch{}}}
      finally{saving=false;lock(false);}
    });
    by('rebase').addEventListener('click',()=>{const item=draft(active),base=saved.get(active);if(!item||!base)return;remember(active,{...item,revision:base.revision});by('conflict').hidden=true;setNotice('已选用新的基础版本。点击保存原稿提交你的编辑。');});
  }
  async function open(id){
    if(!dialog)build();if(dialog.open)return;active=id;const token=++epoch;by('conflict').hidden=true;by('file').value='';refreshFields(draft(id));dialog.showModal();
    by('scope').textContent=settings.publicOnly?'公开展示版 · 文稿只保存在此浏览器。':id===pendingId?'先准备文稿，创建项目时一并保存。':'原稿保存至当前项目，供后续自动协作使用。';
    by('save').textContent=id===pendingId?'加入新项目':'保存原稿';setNotice('');lock(false);
    if(id===pendingId)return;
    reading=true;lock(true);setNotice('正在读取项目原稿…');
    try{const current=await load(id);if(token!==epoch)return;saved.set(id,current);const edit=draft(id);refreshFields(edit||current);updateLinks();
      setNotice(edit?'已恢复未提交的草稿。':current?'已载入第 '+current.revision+' 版。':'可以选择文件，或直接粘贴文稿。');
      if(edit && current && edit.revision!==current.revision){by('conflict').hidden=false;by('remote').textContent=current.name+'\n\n'+current.text;}
    }catch(e){if(token===epoch)setNotice('读取失败：'+e.message+'。可以暂存草稿，稍后重试。',true);}finally{if(token===epoch){reading=false;lock(false);}}
  }
  function takeNew(id){const pending=draft(pendingId);if(!pending)return false;remember(id,pending);remember(pendingId,null);updateLinks();return true;}
  document.addEventListener('click',e=>{const button=e.target.closest('[data-script-open]');if(button&&settings){e.preventDefault();open(button.dataset.scriptOpen);}});
  window.StudioScripts={entry,open,updateLinks,takeNew,save,hasDraft:id=>Boolean(draft(id)),validateNew:()=>{const item=draft(pendingId);if(item)valid(item);},configure:opts=>{settings=opts;}};
})();
