// UI-only role editor. Permission keys, ranks and role IDs remain native values.
function PsStaffModuleIcon({name='staff',className=''}) {
  return psH('span',{className:'ps-staff-module-icon '+className,'aria-hidden':true},psH(PsModuleImage,{name}));
}
function psRoleModule(name) {
  return {waiter:'menu',kitchen:'costing',cashier:'cash',storekeeper:'stock',supervisor:'reports',manager:'branches',administrator:'license',courier:'delivery'}[name]||'staff';
}
function psPermissionModule(group) {
  return {audit:'audit',backup:'backup',businessDay:'reconcile',cash:'cash',catalog:'menu',customers:'partners',delivery:'delivery',discount:'gifts',gifts:'gifts',inventory:'stock',kds:'costing',license:'license',order:'documents',payment:'cash',printer:'printer',printing:'printer',receipt:'documents',recipes:'costing',reports:'reports',roles:'license',settings:'settings',shift:'reconcile',suppliers:'trade',tables:'tables',users:'staff',sales:'trade',purchases:'goods',salary:'cash'}[group]||'settings';
}
function RolePermissionsPanel() {
  const h=psH,{t}=useI18n();
  const [catalogue,setCatalogue]=reactExports.useState(null),[roles,setRoles]=reactExports.useState([]);
  const [selected,setSelected]=reactExports.useState(null),[draft,setDraft]=reactExports.useState([]),[name,setName]=reactExports.useState('');
  const [creating,setCreating]=reactExports.useState(false),[editingName,setEditingName]=reactExports.useState(false);
  const [busy,setBusy]=reactExports.useState(false),[denied,setDenied]=reactExports.useState(false),[error,setError]=reactExports.useState('');
  const [query,setQuery]=reactExports.useState('');
  const prefix=reactExports.useId(),nameInput=reactExports.useRef(null);
  const select=role=>{
    setSelected(role);setName(role?.name||'');setDraft([...(role?.permissions||[])]);
    setCreating(!role);setEditingName(!role||!!role.custom);setQuery('');setError('');
  };
  const load=reactExports.useCallback(async preferred=>{
    try{
      const [cat,list]=await Promise.all([window.pos.roles.catalogue(),window.pos.roles.list()]);
      if(!cat.success||!list.success){
        const failure=!cat.success?cat:list;
        if(/PERMISSION|FORBIDDEN|ACCESS_DENIED/.test(failure.error?.code||'')){setDenied(true);return;}
        throw Error(failure.error?.message||t.common.error);
      }
      setCatalogue(Object.fromEntries(Object.entries(cat.data.groups??{}).filter(([g])=>g!=='reservations'&&g!=='schedule')
        .map(([g,perms])=>[g,(perms??[]).filter(p=>p.key!=='customers.loyalty')])));
      const next=list.data.roles??[];setRoles(next);setError('');
      select(next.find(r=>r.id===preferred)||next[0]||null);
    }catch(e){setError(e?.message||t.common.error);}
  },[t.common.error]);
  reactExports.useEffect(()=>{void load();},[load]);
  reactExports.useEffect(()=>{if(editingName)nameInput.current?.focus();},[editingName]);
  const admin=selected?.id==='role-administrator';
  const toggle=key=>{if(!admin&&!busy)setDraft(prev=>prev.includes(key)?prev.filter(k=>k!==key):[...prev,key]);};
  const save=async()=>{
    if(busy||admin)return;
    if(!name.trim()){setError(psText('Rol adı tələb olunur'));nameInput.current?.focus();return;}
    setBusy(true);setError('');
    try{
      const res=await window.pos.roles.save({id:selected?.id,name:name.trim(),rank:selected?.rank??10,permissions:draft});
      if(!res.success)throw Error(res.error?.message||t.common.error);
      toast(psText('Səlahiyyətlər saxlanıldı — işçilər növbəti girişdə tətbiq edir'),'success');
      const wanted=selected?.id||res.data?.role?.id||res.data?.id;
      await load(wanted);
    }catch(e){setError(e?.message||t.common.error);}finally{setBusy(false);}
  };
  const remove=async()=>{
    if(busy||admin||!selected?.custom)return;
    setBusy(true);setError('');
    try{const res=await window.pos.roles.remove(selected.id);if(!res.success)throw Error(res.error?.message||t.common.error);toast(psText('Rol silindi'),'success');await load();}
    catch(e){setError(e?.message||t.common.error);}finally{setBusy(false);}
  };
  if(denied)return null;
  if(!catalogue)return h('section',{className:'ps-role-workspace'},h('p',{role:error?'alert':'status'},error||psText('Rollar yüklənir…')),error&&h('button',{className:'ps-role-button',onClick:()=>void load()},t.common.retry));
  const original=selected?.permissions||[];
  const dirty=creating||name!==(selected?.name||'')||draft.length!==original.length||draft.some(key=>!original.includes(key));
  const ordered=['order','payment','cash','sales','inventory','catalog','recipes','kds','tables','delivery','users','salary','reports'];
  const groups=Object.keys(catalogue).filter(g=>catalogue[g].length).sort((a,b)=>{
    const i=ordered.indexOf(a),j=ordered.indexOf(b);return (i<0?99:i)-(j<0?99:j)||a.localeCompare(b);
  });
  const normalize=value=>String(value).normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('az').replace(/ı/g,'i');
  const needle=normalize(query.trim());
  const label=p=>{const text=_psPermAz(p);return {label:psText(text.label),hint:psText(text.hint||'')};};
  const shown=groups.map(group=>[group,catalogue[group].filter(p=>!needle||normalize([psText(_psPermGroupAz(group)),label(p).label,label(p).hint,p.key].join(' ')).includes(needle))]).filter(([,perms])=>perms.length);
  const total=Object.values(catalogue).flat().length,enabled=admin?total:Object.values(catalogue).flat().filter(p=>draft.includes(p.key)).length;
  return h('section',{className:'ps-role-workspace'},
    h('header',{className:'ps-role-intro'},h(PsStaffModuleIcon,{name:'license'}),h('div',null,h('h2',null,psText('Rollar və səlahiyyətlər')),h('p',null,psText('Rol seçin və hər səlahiyyəti açıb-bağlayın. Dəyişiklik hər işçinin növbəti girişində qüvvəyə minir.')))),
    h('div',{className:'ps-role-layout'},
      h('aside',{className:'ps-role-rail'},h('div',{className:'ps-role-choices','aria-label':psText('Rollar və səlahiyyətlər')},roles.map(role=>h('button',{
        key:role.id,type:'button','data-role-id':role.id,'aria-pressed':selected?.id===role.id&&!creating,disabled:busy,onClick:()=>select(role)
      },h(PsStaffModuleIcon,{name:psRoleModule(role.name)}),h('span',{className:'ps-role-choice-name'},psRoleLabel(role.name)),h('span',{className:'ps-role-staff-count'},role.staffCount??0)))),
        h('button',{type:'button',className:'ps-role-add','aria-pressed':creating,disabled:busy,onClick:()=>select(null)},h('span',{'aria-hidden':true},'+'),psText('+ Yeni rol').replace(/^\+\s*/,''))),
      h('div',{className:'ps-role-main'},
        h('header',{className:'ps-role-editor-heading'},h('div',{className:'ps-role-editor-title'},h(PsStaffModuleIcon,{name:psRoleModule(selected?.name)}),h('div',null,
          h('h3',null,creating?psText('+ Yeni rol').replace(/^\+\s*/,''):psRoleLabel(selected?.name||'')),
          h('span',{className:'ps-role-member-label'},(selected?.staffCount??0)+psText(' işçi')))),
          h('div',{className:'ps-role-summary'},h(ShieldGlyph,null),h('strong',null,enabled+' / '+total),h('span',null,psText('Səlahiyyətlər')))),
        h('div',{className:'ps-role-tools'},
          h('div',{className:'ps-role-search'},h('span',{className:'ps-role-search-glyph','aria-hidden':true},'⌕'),h('input',{type:'search',value:query,onChange:e=>setQuery(e.target.value),placeholder:t.common.search,'aria-label':t.common.search})),
          !admin&&!editingName&&h('button',{type:'button',className:'ps-role-button',disabled:busy,onClick:()=>setEditingName(true),'aria-expanded':editingName,'aria-controls':prefix+'-name'},psText('Redaktə et'))),
        editingName&&h('label',{className:'ps-role-name',htmlFor:prefix+'-name'},h('span',null,psText('Rolun adı')),h('input',{id:prefix+'-name',ref:nameInput,value:name,disabled:busy||admin,onChange:e=>setName(e.target.value),autoComplete:'off'})),
        error&&h('p',{className:'ps-role-error',role:'alert'},error),
        admin&&h('p',{className:'ps-role-admin-note'},h(ShieldGlyph,null),psText('Administrator həmişə bütün səlahiyyətlərə malikdir — bu, bu ekranda edilən səhvi geri qaytarmağın yeganə yoludur.')),
        h('div',{className:'ps-permission-groups'},shown.map(([group,perms])=>{
          const active=admin?catalogue[group].length:catalogue[group].filter(p=>draft.includes(p.key)).length;
          return h('details',{key:(selected?.id||'new')+'-'+group+'-'+!!needle,className:'ps-permission-group','data-permission-group':group,open:needle?true:undefined},
            h('summary',null,h(PsStaffModuleIcon,{name:psPermissionModule(group)}),h('span',{className:'ps-permission-group-name'},psText(_psPermGroupAz(group))),
              h('span',{className:'ps-permission-count'+(active?' is-enabled':'')},active+' / '+catalogue[group].length),h('span',{className:'ps-permission-chevron','aria-hidden':true},'⌄')),
            h('div',{className:'ps-permission-rows'},perms.map(perm=>{const text=label(perm),checked=admin||draft.includes(perm.key);return h('label',{
              key:perm.key,className:'ps-permission-row'+(checked?' is-checked':''),htmlFor:prefix+'-'+perm.key
            },h('span',{className:'ps-permission-copy'},h('strong',null,text.label),text.hint&&h('small',null,text.hint)),h('input',{
              id:prefix+'-'+perm.key,type:'checkbox',disabled:admin||busy,checked,onChange:()=>toggle(perm.key),'data-permission':perm.key,'aria-label':text.label
            }));})));
        })),
        !shown.length&&h('p',{className:'ps-role-empty',role:'status'},t.common.noResults),
        h('footer',{className:'ps-role-actions'},h('span',{className:'ps-role-action-caption'},h(ShieldGlyph,null),psRoleLabel(selected?.name||name)||psText('Rolun adı')),
          selected?.custom&&h('button',{type:'button',className:'ps-role-button is-danger',disabled:busy,onClick:()=>void remove()},psText('Rolu sil')),
          h('button',{type:'button',className:'ps-role-button',disabled:busy,onClick:()=>creating?select(roles[0]||null):select(selected)},psText('Bağla')),
          h('button',{type:'button',className:'ps-role-button is-primary',disabled:busy||admin||!dirty,onClick:()=>void save()},busy?t.common.saving:t.common.save))
      )));
}
function PsStaffHub(){
  const h=psH,session=useAuthStore(s=>s.session),location=useLocation(),navigate=useNavigate();
  const has=permission=>Boolean(session?.permissions?.includes(permission));
  const tabs=[
    {id:'people',icon:'staff',label:psText('İşçi siyahısı'),allowed:has('users.manage'),component:PsStaffPage},
    {id:'scope',icon:'branches',label:psText('Obyekt və maaş təyinatı'),allowed:has('users.manage'),component:PsStaffScope},
    {id:'salary',icon:'cash',label:psText('Maaş ödənişləri'),allowed:has('salary.manage'),component:OpsSalary},
    {id:'roles',icon:'license',label:psText('Səlahiyyətlər'),allowed:has('roles.manage'),component:RolePermissionsPanel}
  ].filter(tab=>tab.allowed);
  const picked=new URLSearchParams(location.search).get('tab')||'people';
  const current=tabs.find(tab=>tab.id===picked)||tabs[0];
  if(!current)return h('p',{role:'alert'},psText('İşçilər bölməsi üçün səlahiyyətiniz yoxdur.'));
  const choose=id=>{const params=new URLSearchParams(location.search);params.set('tab',id);navigate(location.pathname+'?'+params.toString(),{replace:true});};
  return h('div',{className:'ps-staff-hub ps-staff-hub--redesigned'},
    location.pathname==='/admin/staff'?h('header',null,h('h1',null,psText('İşçilər')),h('p',null,psText('Giriş hesabı, obyekt təyinatı və maaşları buradan idarə edin.'))):null,
    h('nav',{'aria-label':psText('İşçilər bölmələri'),className:'ps-staff-tabs'},tabs.map(tab=>h('button',{
      key:tab.id,type:'button','aria-pressed':tab.id===current.id,'aria-current':tab.id===current.id?'page':undefined,onClick:()=>choose(tab.id)
    },h(PsStaffModuleIcon,{name:tab.icon}),h('span',null,tab.label)))),h(current.component,{key:current.id}));
}
