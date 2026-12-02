export function amount(piasters){const value=(Number(piasters||0)/100).toLocaleString('en-EG',{minimumFractionDigits:2,maximumFractionDigits:2});return localStorage.getItem('equiplink-language')==='ar'?`${value} ج.م`:`EGP ${value}`;}
export function rentalUnitDays(unit){return unit==='month'?30:unit==='year'?365:1;}
export function listedUnitRate(item,unit){const gross=(Number(item?.dailyRate)||0)*rentalUnitDays(unit);const discount=unit==='month'?Number(item?.monthlyDiscountBps)||0:unit==='year'?Number(item?.yearlyDiscountBps)||0:0;return Math.max(0,gross-Math.round(gross*discount/10000));}
export function rentalUnitLabel(unit,language='en'){const names={day:['day','يوم'],month:['month','شهر'],year:['year','سنة']};return names[unit]?.[language==='ar'?1:0]||names.day[0];}
export function rentalUnitCount(count,unit,language='en'){const label=rentalUnitLabel(unit,language);return language==='ar'?`${count} ${label}`:`${count} ${label}${count===1?'':'s'}`;}
export const dayString=(offset)=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
export const dateInputString=(timestamp)=>{const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(timestamp);const value=Object.fromEntries(parts.map(part=>[part.type,part.value]));return `${value.year}-${value.month}-${value.day}`;};
export const addInputDays=(date,offset)=>{const next=new Date(`${date}T00:00:00.000Z`);next.setUTCDate(next.getUTCDate()+offset);return next.toISOString().slice(0,10);};
export const displayDate=(date)=>date?date.split('-').reverse().join('/') : '';
export function adminLanding(user){const permissions=user?.adminPermissions||[];if(user?.isRootAdmin||permissions.includes('dashboard'))return 'Overview';for(const [permission,page] of [['companies','Companies'],['inspections','Inspection companies'],['rentals','Rentals'],['claims','Claims'],['finance','Statements']])if(permissions.includes(permission))return page;return 'Overview';}

// Shows the sign-in screen and the role-aware workspace after login.
export function roleName(role){return ({company:'Company account',inspection_admin:'Inspection company admin',inspector:'Independent inspector',admin:'Platform admin'})[role]||role;}

// Provides email and password sign-in and company registration.
export function icon(label){const icons={Home:'⌂',Marketplace:'⌕','My equipment':'▰',Requests:'↗',Rentals:'⇄',Wallet:'◉',Inbox:'▤',Inspections:'⌕','My tasks':'✓',Overview:'◫',Companies:'⌂','Admin accounts':'♙',Claims:'!',Statements:'≋',Ledger:'⊞',Notifications:'♧',Help:'?'};return icons[label]||'•';}

// Displays helpful counts and gives each role a direct next step.
