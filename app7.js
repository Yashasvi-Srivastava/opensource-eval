const dmrcLinesStatic = [
  "Red Line","Yellow Line","Blue Line","Violet Line","Green Line",
  "Pink Line","Magenta Line","Airport Express","Grey Line","Aqua Line"
];


const latInput = document.getElementById('lat');
const lonInput = document.getElementById('lon');
const refreshBtn = document.getElementById('refreshBtn');
const statusEl = document.getElementById('status');
const locationNameEl = document.getElementById('locationName');
const coordsEl = document.getElementById('coords');
const lastUpdateEl = document.getElementById('lastUpdate');
const currentTempEl = document.getElementById('currentTemp');
const currentWeatherText = document.getElementById('currentWeatherText');
const windEl = document.getElementById('wind');
const pressureEl = document.getElementById('pressure');
const metroListEl = document.getElementById('metroList');

const metroMode = document.getElementById('metroMode');
const customUrlInput = document.getElementById('customUrl');

const tempCtx = document.getElementById('tempChart').getContext('2d');
const tempChart = new Chart(tempCtx, {
  type: 'line',
  data: { labels: [], datasets: [{ label: '°C', data: [], tension: 0.25, borderWidth:2, pointRadius:2 }] },
  options: {
    plugins:{legend:{display:false}},
    scales:{y:{beginAtZero:false}}
  }
});


function setStatus(kind, text){
  
  statusEl.className = 'status ' + kind;
  statusEl.textContent = text;
}
function nowString(){ return new Date().toLocaleString(); }


async function fetchWeather(lat, lon){
  const now = new Date();
  const endDate = now.toISOString().slice(0,10);
  const past = new Date(now.getTime() - 24*60*60*1000);
  const startDate = past.toISOString().slice(0,10);

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
              `&hourly=temperature_2m&current_weather=true&timezone=auto&start_date=${startDate}&end_date=${endDate}`;

  const resp = await fetch(url);
  if(!resp.ok) throw new Error('Weather API error: ' + resp.status);
  return resp.json();
}


async function fetchCustomMetro(url){
  const resp = await fetch(url);
  if(!resp.ok) throw new Error('Custom metro URL error: ' + resp.status);
  return resp.json();
}


function statusToDotClass(statusText){
  if(!statusText) return 'good';
  const s = statusText.toLowerCase();
  if(s.includes('delay') || s.includes('minor') || s.includes('reduced')) return 'warn';
  if(s.includes('disruption') || s.includes('suspended') || s.includes('major') || s.includes('closed')) return 'bad';
  return 'good';
}
function renderStaticDmrc(){
  metroListEl.innerHTML = '';
  dmrcLinesStatic.forEach(name => {
    const div = document.createElement('div');
    div.className = 'line';
    div.innerHTML = `<div class="name"><span class="dot good"></span>${name}</div><div class="statusText">Operational</div>`;
    metroListEl.appendChild(div);
  });
}
function renderCustomLines(items){
  metroListEl.innerHTML = '';
  if(!Array.isArray(items)){
    metroListEl.innerHTML = '<div class="muted">Custom data should be an array of {name,status} objects.</div>';
    return;
  }
  items.forEach(it => {
    const name = it.name || it.line || it.id || 'Unknown';
    const st = it.status || it.state || it.message || 'Status unknown';
    const dotClass = statusToDotClass(st);
    const div = document.createElement('div');
    div.className = 'line';
    div.innerHTML = `<div class="name"><span class="dot ${dotClass}"></span>${name}</div><div class="statusText">${st}</div>`;
    metroListEl.appendChild(div);
  });
}


async function updateAll(){
  try{
    setStatus('fetch','Fetching...');
    const lat = parseFloat(latInput.value) || 28.7041;
    const lon = parseFloat(lonInput.value) || 77.1025;

    locationNameEl.textContent = 'Here is your location';
    coordsEl.textContent = `Lat: ${lat.toFixed(4)}, Lon: ${lon.toFixed(4)}`;

   
    const metroChoice = metroMode.value;
    const promises = [ fetchWeather(lat, lon) ];

    if(metroChoice === 'custom'){
      const url = customUrlInput.value.trim();
      if(url) promises.push(fetchCustomMetro(url));
      else promises.push(Promise.resolve(null));
    } else {
      promises.push(Promise.resolve(null));
    }

    const [weatherData, metroData] = await Promise.all(promises);

    
    if(weatherData && weatherData.current_weather){
      currentTempEl.textContent = `${weatherData.current_weather.temperature.toFixed(1)} °C`;
      currentWeatherText.textContent = `Wind ${weatherData.current_weather.windspeed} m/s • Dir ${weatherData.current_weather.winddirection}°`;
      windEl && (windEl.textContent = `${weatherData.current_weather.windspeed} m/s`);
      pressureEl && (pressureEl.textContent = weatherData.elevation ? `elev ${Math.round(weatherData.elevation)}m` : '—');
    } else {
      currentTempEl.textContent = '— °C';
      currentWeatherText.textContent = '—';
    }

    
    const times = (weatherData.hourly && weatherData.hourly.time) || [];
    const temps = (weatherData.hourly && weatherData.hourly.temperature_2m) || [];
    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 24*60*60*1000);
    const labels = [], values = [];
    for(let i=0;i<times.length;i++){
      const t = new Date(times[i]);
      if(t >= oneDayAgo && t <= now){
        labels.push(t.toLocaleTimeString([], {hour:'numeric', hour12:true}));
        values.push(temps[i]);
      }
    }
    if(labels.length === 0 && times.length > 0){
      const start = Math.max(0, times.length - 24);
      for(let i=start;i<times.length;i++){
        labels.push(new Date(times[i]).toLocaleTimeString([], {hour:'numeric', hour12:true}));
        values.push(temps[i]);
      }
    }
    tempChart.data.labels = labels;
    tempChart.data.datasets[0].data = values;
    tempChart.update();

   
    if(metroChoice === 'static'){
      renderStaticDmrc();
    } else {
      if(!customUrlInput.value.trim()){
        metroListEl.innerHTML = '<div class="muted">No custom URL provided. Paste a JSON endpoint and select Custom to use it.</div>';
      } else if(metroData){
        renderCustomLines(metroData);
      } else {
        metroListEl.innerHTML = '<div class="muted">Failed to fetch custom metro data.</div>';
      }
    }

    lastUpdateEl.textContent = nowString();
    setStatus('updated','Updated');
  } catch(err){
    console.error(err);
    setStatus('error', 'Error');
    metroListEl.innerHTML = '<div class="muted">Kuch error hua — console dekhe (F12) for details.</div>';
  }
}

refreshBtn.addEventListener('click', updateAll);
metroMode.addEventListener('change', ()=> {
  if(metroMode.value === 'custom') customUrlInput.style.display = 'inline-block';
  else customUrlInput.style.display = 'none';
});
customUrlInput.addEventListener('keydown', (e)=> { if(e.key === 'Enter') updateAll(); });


setInterval(updateAll, 60*1000);


document.addEventListener('DOMContentLoaded', ()=> { renderStaticDmrc(); updateAll(); });
