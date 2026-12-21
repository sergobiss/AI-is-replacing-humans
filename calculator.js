
const $=id=>document.getElementById(id);
const fields=[
 ['net','Зарплата на руки',95000,'₽',1,10000000],
 ['tax','Эффективная ставка НДФЛ',13,'%',0,90],
 ['insurance','Страховые взносы',30,'%',0,100],
 ['desk','Рабочее место',8000,'₽',0,1000000],
 ['hours','Рабочее время',160,'ч',1,744],
 ['share','Экономия времени до проверки',30,'%',0,100],
 ['audit','Проверка на человека',8,'ч/мес.',0,744],
 ['license','Подписка на человека',3500,'₽/мес.',0,1000000],
 ['api','Использование API',12000,'₽/мес.',0,10000000],
 ['setup','Разовое внедрение',80000,'₽',0,100000000]
];
fields.forEach(([id,title,v,unit,min,max],i)=>{
 const l=document.createElement('label');
 l.innerHTML=title+'<span><input id="'+id+'" type="number" required min="'+min+'" max="'+max+'" step="'+(['tax','insurance','share','audit'].includes(id)?'0.1':'1')+'" value="'+v+'">'+unit+'</span>';
 $(i<5?'staffFields':'aiFields').append(l);
});
let period = 1;
const context = readContext();
const draftKey = 'ai-job:calculator';
function readContext() {
  let data;
  try {
    data = location.hash.includes('job=')
      ? Object.fromEntries(new URLSearchParams(location.hash.slice(1)))
      : JSON.parse(sessionStorage.getItem('ai-job:context'));
  } catch { return null; }
  if (!data || typeof data.job !== 'string' || !data.job.trim()) return null;
  const staff = Number(data.staff);
  const net = Number(data.net);
  if (!Number.isInteger(staff) || staff < 1 || staff > 100 ||
      !Number.isInteger(net) || net < 1 || net > 10000000) return null;
  return { job:data.job.slice(0,100), staff, net, period:Number(data.period)===12?12:1 };
}

const fmt=(x,n=0)=>x.toLocaleString('ru-RU',{maximumFractionDigits:n});
const rub=x=>fmt(x)+' ₽';
const put=(id,t)=>$(id).textContent=t;
function update(){
 const form=$('settings');
 const error=!form.checkValidity()?'Проверьте выделенные значения. Все поля должны быть заполнены.':+$('audit').value>+$('hours').value?'Проверка на человека не может превышать месячное рабочее время.':'';
 put('error',error);$('result').hidden=!!error;document.querySelector('details').hidden=!!error;
 if(error)return;
 const [net,tax,insurance,desk,hours,share,audit,license,api,setup]=fields.map(([id])=>Number($(id).value));
 const n=Number($('staff').value),fixed=form.elements.mode.value==='fixed';
 const gross=net/(1-tax/100),fees=gross*insurance/100;
 const free=hours*share/100-audit;
 const paid=fixed?1:Math.max(0,1-free/hours);
 const salaries=(gross+fees)*n;
 const baseline=salaries+n*desk, labor=salaries*paid+n*desk;
 const tech=n*license+api;
 const recurring=baseline-labor-tech;
 const before=baseline*period,after=(labor+tech)*period+setup;
 const diff=before-after,delta=Math.round(before)-Math.round(after);
 const peak=Math.max(before,after);
 put('before',rub(before));put('after',rub(after));
 $('base').style.width=100*before/peak+'%';$('work').style.width=100*period*labor/peak+'%';$('tools').style.width=100*(tech*period+setup)/peak+'%';
 $('score').classList.toggle('loss',delta<0);
 put('caption',(delta<0?'Дополнительные расходы':delta>0?'Экономия':'Расходы равны')+(period===1?' за первый месяц':' за первый год'));
 put('delta',rub(Math.abs(delta)));put('percent',(delta<0?'+':delta>0?'−':'')+fmt(Math.abs(diff/before*100),1)+'% к затратам без ИИ');
 $('saved').previousElementSibling.textContent=free<0?'Дополнительное время':'Высвободится времени';
 put('saved',fmt(Math.abs(free)*n*period,1)+' ч');put('review',fmt(audit*n*period,1)+' ч');
 put('payback',recurring<0.005?'Нет экономии':setup===0?'Сразу':fmt(Math.ceil(setup/recurring*10)/10,1)+' мес.');
 const explanation=fixed?'Оклады сохраняются. Высвобождённые часы можно направить на другие задачи, но сами по себе они не уменьшают фонд оплаты труда.':'В этом сценарии организация оплачивает только фактически отработанные часы, включая проверку результатов ИИ.';
 put('note',explanation+' После внедрения ежемесячные расходы '+(Math.round(recurring)===0?'останутся прежними.':(recurring>0?'снизятся на ':'вырастут на ')+rub(Math.abs(recurring))+'.'));
 $('breakdown').replaceChildren();
 for(const [text,amount] of [['Начисленная зарплата с ИИ',gross*paid*n*period],['В том числе удержанный НДФЛ',(gross-net)*paid*n*period],['Взносы работодателя',fees*paid*n*period],['Рабочие места',desk*n*period],['Подписки',license*n*period],['Запросы к API',api*period],['Внедрение',setup],['Всего с ИИ',after]]){
 const tr=$('breakdown').insertRow();tr.insertCell().textContent=text;tr.insertCell().textContent=rub(amount);
 if(text.startsWith('В том'))tr.className='muted';
 }
}

const form = $('settings');
const ids = ['staff', ...fields.map(field => field[0])];

function saveDraft() {
  if (!form.checkValidity() || +$('audit').value > +$('hours').value) return;
  const draft = {
    context, period, mode:form.elements.mode.value,
    values: Object.fromEntries(ids.map(id => [id, $(id).value]))
  };
  try { sessionStorage.setItem(draftKey, JSON.stringify(draft)); } catch {}
}

function selectPeriod(months) {
  period = months;
  $('month').setAttribute('aria-pressed', months===1);
  $('year').setAttribute('aria-pressed', months===12);
  update();
}

function initialize(restore) {
  form.reset();
  let months = context?.period ?? 1;
  if (context) {
    put('profession',context.job);
    $('staff').value = context.staff;
    $('net').value = context.net;
    put('settings-note','Стартовая зарплата — медиана из анализа (' + rub(context.net) + '). Остальные затраты и ставки заданы для примера.');
  }
  if (restore) {
    let draft;
    try { draft = JSON.parse(sessionStorage.getItem(draftKey)); } catch {}
    if (draft && JSON.stringify(draft.context)===JSON.stringify(context) &&
        ids.every(id => typeof draft.values?.[id]==='string')) {
      for (const id of ids) $(id).value=draft.values[id];
      if (draft.mode==='variable') form.elements.mode.value='variable';
      months = draft.period===12 ? 12 : 1;
    }
  }
  $('slide').value = $('staff').value;
  selectPeriod(months);
}
$('month').onclick=()=>{selectPeriod(1); saveDraft();};
$('year').onclick=()=>{selectPeriod(12); saveDraft();};
form.oninput=event=>{
  if (event.target.id==='slide') $('staff').value=event.target.value;
  if (event.target.id==='staff' && event.target.validity.valid) $('slide').value=event.target.value;
  update();
  saveDraft();
};
form.onsubmit=event=>event.preventDefault();
$('reset').onclick=()=>{initialize(false);saveDraft();};
window.addEventListener('pageshow', event => {
  if (event.persisted) {
    if (JSON.stringify(readContext())!==JSON.stringify(context)) location.reload();
    else initialize(true);
  }
});
initialize(true);
