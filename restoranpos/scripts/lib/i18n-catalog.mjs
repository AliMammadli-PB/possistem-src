import ts from 'typescript';

const TEXT_PROPS = new Set(['children','label','title','hint','placeholder','aria-label','alt','message','description','empty','emptyText','confirmText','cancelText','text','caption','subtitle','head']);
const RAW_PROPS = new Set(['id','key','value','type','name','method','action','code','status','role','className','class','style','to','href','src','path','accept','format','connection','kind','defaultValue']);
const HELPERS = new Set(['psAdminText','psLang4','psQrText','psBizText','L']);
export function templateText(node) {
  if (ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (!ts.isTemplateExpression(node)) return null;
  return node.head.text+node.templateSpans.map((s,i)=>`{ps${i}}`+s.literal.text).join('');
}
export function inspectCatalog(source, known=[]) {
  const ast=ts.createSourceFile('restaurant.js',source,ts.ScriptTarget.Latest,true);
  const start=source.indexOf('const az = {'), knownSet=new Set(known), edits=[], keys=new Set(), aliases={az:{},tr:{},ru:{}};
  const name=n=>n?.getText(ast).replace(/^['"]|['"]$/g,'');
  const dictionaries={};
  for(const n of ast.statements) if(ts.isVariableStatement(n)) for(const d of n.declarationList.declarations) if(['az','en','tr'].includes(d.name.getText(ast))) dictionaries[d.name.getText(ast)]=d.initializer;
  function dictionary(n,path,out) { if(ts.isObjectLiteralExpression(n))for(const p of n.properties)if(ts.isPropertyAssignment(p))dictionary(p.initializer,[...path,name(p.name)],out);else{} else if(ts.isStringLiteralLike(n))out[path.join('.')]=n.text; }
  const values={};for(const [id,n]of Object.entries(dictionaries)){values[id]={};dictionary(n,[],values[id]);}
  for(const [path,en]of Object.entries(values.en||{})){keys.add(en);for(const id of ['az','tr'])if(values[id]?.[path])aliases[id][en]=values[id][path];}
  function callKind(n){return ts.isCallExpression(n)?n.expression.getText(ast):'';}
  function blocked(n){
    let child=n;
    for(let p=n.parent;p;child=p,p=p.parent){
      if(ts.isFunctionDeclaration(p)&&(/^(psI18n|psLangList|psLangIds|psLangDir|psMapDict|psDictFor|psText|psTemplate|psStartDomTranslator)/.test(p.name?.text||'')||['psAdminText','psLang4'].includes(p.name?.text)))return true;
      if(ts.isVariableDeclaration(p)&&['az','tr','en','psRuDict','PS_RU_ADMIN','LANGS','DICTS'].includes(name(p.name)))return true;
      if(ts.isCaseClause(p)&&p.expression===child)return true;
      if(ts.isBinaryExpression(p)&&[ts.SyntaxKind.EqualsEqualsEqualsToken,ts.SyntaxKind.ExclamationEqualsEqualsToken,ts.SyntaxKind.EqualsEqualsToken,ts.SyntaxKind.ExclamationEqualsToken].includes(p.operatorToken.kind))return true;
      if(ts.isPropertyAssignment(p)&&p.name===child)return true;
      if(ts.isPropertyAssignment(p)&&RAW_PROPS.has(name(p.name)))return true;
      if(ts.isPropertyAssignment(p)&&TEXT_PROPS.has(name(p.name)))return false;
      if(ts.isPropertyAssignment(p)&&!TEXT_PROPS.has(name(p.name))&&p.initializer===child)return true;
      if(ts.isCallExpression(p)){
        const c=callKind(p);
        if(c==='toast'&&p.arguments.indexOf(child)>0)return true;
        if(/^jsxRuntimeExports\.(jsx|jsxs)$/.test(c)&&p.arguments.indexOf(child)>=2)return true;
        if(/^(psH|h|reactExports\.createElement|jsxRuntimeExports\.jsx|jsxRuntimeExports\.jsxs)$/.test(c)&&p.arguments.indexOf(child)<2)return true;
        if(HELPERS.has(c)||c==='psText'||c==='psTemplate'||(c==='t'&&p.arguments.length>=3))return true;
        if(/\.(replace|replaceAll|includes|startsWith|endsWith|match|matchAll|split|indexOf|setItem|getItem|removeItem|set|get|invoke|call|query|exec|prepare|test|join|sort|localeCompare|toLocaleString|toLocaleDateString|toLocaleTimeString)$/.test(c))return true;
        if(/^(fetch|RegExp|encodeURIComponent|decodeURIComponent)$/.test(c))return true;
        if(p.arguments.includes(child)&&!(/^(psH|h|reactExports\.createElement|jsxRuntimeExports\.jsx|jsxRuntimeExports\.jsxs|toast|alert|confirm|setError|setMessage|String)$/.test(c)))return true;
      }
      if(ts.isArrayLiteralExpression(p)&&p.elements[0]===child&&ts.isArrayLiteralExpression(p.parent))return true;
      if(ts.isArrayLiteralExpression(p)&&ts.isPropertyAccessExpression(p.parent)&&p.parent.expression===p){
        // In [id, label] tuples the first entry was refused above; translate
        // only the static label. Flat arrays of role/payment IDs stay raw.
        if(ts.isArrayLiteralExpression(child))return false;
        const value=templateText(n)||'';
        if(!/[əƏöÖüÜğĞıİçÇşŞA-Z]/.test(value))return true;
      }
      if(ts.isFunctionLike(p))break;
    }
    return false;
  }
  function visible(n){
    for(let c=n,p=n.parent;p;c=p,p=p.parent){
      if(ts.isPropertyAssignment(p)&&TEXT_PROPS.has(name(p.name)))return true;
      if(ts.isCallExpression(p)){
        const k=callKind(p), i=p.arguments.indexOf(c);
        if((/^(psH|h|reactExports\.createElement)$/.test(k)&&i>=2)||/^(toast|alert|confirm|setError|setMessage)$/.test(k))return true;
      }
      if(ts.isFunctionLike(p))break;
    }return false;
  }
  function meaningful(text){return !!text&&!/^(Aあ|possistem|v|i\d{6,})$/i.test(text)&&/[\p{L}]/u.test(text)&&text.length<1600&&!/[<>]|reactExports|jsxRuntimeExports|\.replace\(|=>|^\s*(?:SELECT|INSERT|UPDATE|DELETE|PRAGMA)\s/i.test(text)&&!/^\s*(?:https?:|data:|win:|usb:|tcp:|serial:|[.#/]|application\/)/.test(text)&&!text.includes('\\"')&&!text.includes(';Kod;');}
  function visit(n){
    if(n.getStart(ast)<start){ts.forEachChild(n,visit);return;}
    if(ts.isVariableDeclaration(n)&&['az','tr','en','psRuDict','PS_RU_ADMIN','LANGS','DICTS'].includes(name(n.name)))return;
    if(ts.isFunctionDeclaration(n)&&(/^(psI18n|psLangList|psLangIds|psLangDir|psMapDict|psDictFor|psText|psTemplate|psTranslateMessage|psStartDomTranslator)/.test(n.name?.text||'')||['psAdminText','psLang4'].includes(n.name?.text)))return;
    if(ts.isCallExpression(n)){
      const k=callKind(n), offset=k==='psBizText'?1:0;
      if(k==='psText') {const text=templateText(n.arguments[0]);if(text)keys.add(text);}
      if(k==='psTemplate'&&ts.isArrayLiteralExpression(n.arguments[0])){
        const parts=n.arguments[0].elements.map(templateText);if(parts.every(v=>v!==null))keys.add(parts.map((p,i)=>p+(i<parts.length-1?`{ps${i}}`:'')).join(''));
      }
      if(HELPERS.has(k)||(k==='t'&&n.arguments.length>=3)){
        const a=n.arguments.slice(offset).map(templateText);
        if(a[0]&&a[2]){keys.add(a[0]);keys.add(a[2]);aliases.az[a[2]]=a[0];aliases.tr[a[2]]=a[1];if(a[3])aliases.ru[a[2]]=a[3];}
      }
    }
    const text=templateText(n);
    const labelLike=text!==null&&(/[əƏöÖüÜğĞıİçÇşŞ]/.test(text)||(/[A-Z]/.test(text)&&!/^[_A-Z\d-]+$/.test(text)));
    if(text!==null&&meaningful(text)&&!blocked(n)&&((knownSet.has(text)&&labelLike)||visible(n))){
      keys.add(text);
      if(ts.isTemplateExpression(n)){
        const parts=[n.head.text,...n.templateSpans.map(s=>s.literal.text)],vars=n.templateSpans.map(s=>s.expression.getText(ast));
        edits.push({start:n.getStart(ast),end:n.end,text:`psTemplate(${JSON.stringify(parts)}, [${vars.join(', ')}])`,source:text});return;
      }
      edits.push({start:n.getStart(ast),end:n.end,text:`psText(${n.getText(ast)})`,source:text});return;
    }
    ts.forEachChild(n,visit);
  }
  visit(ast);
  return {keys:[...keys],aliases,edits,values};
}
