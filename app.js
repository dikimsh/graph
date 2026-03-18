/**
 * 성능곡선도 앱 - 유량(Q) vs 양정(H)
 * 유량 단위: m³/h, m³/min, LPM
 * 양정 단위: m
 */

const MAX_CURVES = 10;
const MAX_FLOW_COLS = 10;
const MAX_HEAD = 310;

// 단위 변환 (기준: m³/h)
const FLOW_TO_M3H = {
  m3h: 1,
  m3min: 60,
  lpm: 60 / 1000
};

const FLOW_LABELS = {
  m3h: 'm³/h',
  m3min: 'm³/min',
  lpm: 'LPM'
};

const DEFAULT_COLOR = '#000000';

const PRESET_COLORS = ['#000000', '#2563eb', '#dc2626', '#16a34a', '#ea580c', '#9333ea', '#0891b2', '#ca8a04', '#4f46e5', '#c026d3', '#4b5563', '#9ca3af'];

let chart = null;

// DOM 요소
const pointsContainer = document.getElementById('pointsContainer');
const generateChartBtn = document.getElementById('generateChart');
const downloadPngBtn = document.getElementById('downloadPng');

// 흰색 배경 플러그인 (PNG 다운로드용)
const whiteBackgroundPlugin = {
  id: 'whiteBackground',
  beforeDraw(chart) {
    const ctx = chart.ctx;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, chart.width, chart.height);
    ctx.restore();
  }
};

// 곡선별 레이블 표시 플러그인 (그래프 앞, 가독성) - fontSize로 텍스트 크기 조절
function createCurveLabelPlugin(fontSize = 12) {
  return {
    id: 'curveLabel',
    afterDraw(chart) {
      const ctx = chart.ctx;
      const xScale = chart.scales.x;
      if (!xScale) return;
      const labelX = xScale.left + 8;
      const pad = Math.max(2, Math.floor(fontSize / 3));
      const boxH = Math.max(12, fontSize + 4);
      chart.data.datasets.forEach((dataset, i) => {
        const meta = chart.getDatasetMeta(i);
        if (!meta.data || meta.data.length === 0) return;
        const firstPoint = meta.data[0];
        const label = dataset.label || '';
        if (!label) return;
        const color = dataset.borderColor || '#000000';
        ctx.save();
        ctx.font = `${fontSize}px sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const metrics = ctx.measureText(label);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(labelX - 2, firstPoint.y - boxH / 2, metrics.width + pad * 2, boxH);
        ctx.fillStyle = color;
        ctx.fillText(label, labelX + pad, firstPoint.y);
        ctx.restore();
      });
    }
  };
}
const curveLabelPlugin = createCurveLabelPlugin(12);

// 커스텀 그리드 플러그인 (10m 간격 가는선)
const customGridPlugin = {
  id: 'customHeadGrid',
  beforeDraw(chart) {
    const ctx = chart.ctx;
    const yScale = chart.scales.y;
    const xScale = chart.scales.x;
    if (!yScale || !xScale) return;

    const left = xScale.left;
    const right = xScale.right;
    const yMin = yScale.min;
    const yMax = yScale.max;

    const start10 = Math.ceil(yMin / 10) * 10;
    for (let h = start10; h <= yMax; h += 10) {
      const y = yScale.getPixelForValue(h);
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.15)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
      ctx.restore();
    }
  }
};

function buildTable() {
  pointsContainer.innerHTML = '';
  // H 행 10개 (각 곡선: 레이블 + 색상 + H값 10개)
  for (let row = 0; row < MAX_CURVES; row++) {
    const tr = document.createElement('tr');
    tr.className = 'h-row';
    const colorSwatches = PRESET_COLORS.map(c => `<button type="button" class="color-option ${c === DEFAULT_COLOR ? 'selected' : ''}" data-color="${c}" data-row="${row}" style="background-color:${c}" title="${c}"></button>`).join('');
    tr.innerHTML = `<td class="h-label-cell"><input type="text" class="label-input" placeholder="레이블" data-row="${row}" data-type="label" maxlength="13"><div class="color-picker" data-row="${row}"><button type="button" class="color-trigger" data-color="${DEFAULT_COLOR}" style="background-color:${DEFAULT_COLOR}" title="색상 선택"></button><div class="color-grid" hidden>${colorSwatches}</div></div></td>`;
    for (let col = 0; col < MAX_FLOW_COLS; col++) {
      const td = document.createElement('td');
      td.innerHTML = `<input type="number" step="any" placeholder="m" data-row="${row}" data-col="${col}" data-type="head" min="0" max="310">`;
      tr.appendChild(td);
    }
    pointsContainer.appendChild(tr);
  }
  // Q 행 1개 (유량 공통, 첫 셀에 단위 선택)
  const qTr = document.createElement('tr');
  qTr.className = 'q-row';
  qTr.innerHTML = `
    <td class="q-unit-cell">
      <select id="flowUnit">
        <option value="m3h">m³/h</option>
        <option value="m3min">m³/min</option>
        <option value="lpm">LPM</option>
      </select>
    </td>
  `;
  for (let col = 0; col < MAX_FLOW_COLS; col++) {
    const td = document.createElement('td');
    td.innerHTML = `<input type="number" step="any" class="flow-input" data-col="${col}" data-type="flow" min="0">`;
    qTr.appendChild(td);
  }
  pointsContainer.appendChild(qTr);
  updateFlowPlaceholders();
  attachDataInputListeners();
}

function attachDataInputListeners() {
  const onDataChange = () => {
    if (chart) updateChart();
  };
  pointsContainer.querySelectorAll('input[data-type="head"], input[data-type="flow"]').forEach((input) => {
    input.addEventListener('input', onDataChange);
  });
  pointsContainer.querySelectorAll('.color-picker').forEach((picker) => {
    const trigger = picker.querySelector('.color-trigger');
    const grid = picker.querySelector('.color-grid');
    const options = picker.querySelectorAll('.color-option');
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = !grid.hidden;
      closeAllColorGrids();
      if (!isOpen) {
        grid.hidden = false;
        requestAnimationFrame(() => positionColorPopup(trigger, grid));
      }
    });
    options.forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const color = opt.dataset.color;
        options.forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        trigger.dataset.color = color;
        trigger.style.backgroundColor = color;
        grid.hidden = true;
        onDataChange();
      });
    });
  });
  document.addEventListener('click', closeAllColorGrids);
}

function closeAllColorGrids() {
  pointsContainer.querySelectorAll('.color-grid').forEach((g) => {
    g.hidden = true;
    g.style.position = '';
    g.style.top = '';
    g.style.bottom = '';
    g.style.left = '';
  });
}

function positionColorPopup(trigger, grid) {
  const rect = trigger.getBoundingClientRect();
  const gridRect = grid.getBoundingClientRect();
  const vh = window.innerHeight;
  const vw = window.innerWidth;
  const spaceBelow = vh - rect.bottom;
  const spaceAbove = rect.top;
  const popupHeight = gridRect.height;
  const popupWidth = gridRect.width;
  let top, left;
  if (spaceBelow >= popupHeight + 8) {
    top = rect.bottom + 2;
  } else if (spaceAbove >= popupHeight + 8) {
    top = rect.top - popupHeight - 2;
  } else {
    top = Math.max(8, Math.min(rect.top, vh - popupHeight - 8));
  }
  left = Math.max(8, Math.min(rect.left, vw - popupWidth - 8));
  grid.style.position = 'fixed';
  grid.style.top = `${top}px`;
  grid.style.left = `${left}px`;
}

function getFlowUnit() {
  const el = document.getElementById('flowUnit');
  return el ? el.value : 'm3h';
}

function updateFlowPlaceholders() {
  const label = getFlowLabel();
  document.querySelectorAll('.flow-input').forEach((input) => {
    input.placeholder = label;
  });
}

function getCurvesData() {
  const unit = getFlowUnit();
  const factor = FLOW_TO_M3H[unit];
  const curves = [];

  const hRows = pointsContainer.querySelectorAll('tr.h-row');
  const qRow = pointsContainer.querySelector('tr.q-row');
  const qInputs = qRow ? Array.from(qRow.querySelectorAll('input[data-type="flow"]')) : [];

  hRows.forEach((hRow, rowIdx) => {
    const hInputs = Array.from(hRow.querySelectorAll('input[data-type="head"]'));
    const points = [];

    for (let colIdx = 0; colIdx < qInputs.length && colIdx < hInputs.length; colIdx++) {
      const q = parseFloat(qInputs[colIdx]?.value);
      const h = parseFloat(hInputs[colIdx]?.value);
      if (!isNaN(q) && !isNaN(h) && h >= 0 && h <= MAX_HEAD) {
        points.push({ x: q * factor, y: h });
      }
    }

    if (points.length > 0) {
      const labelInput = hRow.querySelector('input[data-type="label"]');
      const colorTrigger = hRow.querySelector('.color-trigger');
      const label = (labelInput?.value || '').trim() || `곡선 ${rowIdx + 1}`;
      const color = (colorTrigger?.dataset.color || DEFAULT_COLOR).toLowerCase();
      curves.push({ points, label, color });
    }
  });

  return curves;
}

function getFlowLabel() {
  return FLOW_LABELS[getFlowUnit()];
}

function getDataBounds(curves) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  curves.forEach((curve) => {
    curve.points.forEach((p) => {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    });
  });
  const padX = maxX > minX ? (maxX - minX) * 0.05 : 1;
  const padY = maxY > minY ? (maxY - minY) * 0.05 : 5;
  return {
    xMin: Math.max(0, minX - padX),
    xMax: Math.max(minX + 1, maxX + padX),
    yMin: 0,
    yMax: Math.min(MAX_HEAD, Math.max(minY + 1, maxY + padY))
  };
}

function updateChart() {
  const curves = getCurvesData();
  const bounds = curves.length > 0 ? getDataBounds(curves) : { xMin: 0, xMax: 100, yMin: 0, yMax: MAX_HEAD };
  const datasets = curves.length > 0 ? curves.map((curve) => {
    const c = curve.color || '#000000';
    return {
      label: curve.label,
      data: curve.points.map(p => ({ x: p.x, y: p.y })),
      borderColor: c,
      backgroundColor: c + '15',
      borderWidth: 1,
      fill: false,
      tension: 0.3,
      pointRadius: 2.5,
      pointHoverRadius: 4,
      pointBackgroundColor: c,
      pointBorderColor: c
    };
  }) : [{
    label: '데이터 없음',
    data: [],
    borderColor: '#ccc',
    borderWidth: 0
  }];

  if (!chart) {
    chart = new Chart(document.getElementById('performanceChart'), {
      type: 'line',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          intersect: false,
          mode: 'index'
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const unit = getFlowUnit();
                const factor = FLOW_TO_M3H[unit];
                const displayFlow = (ctx.parsed.x / factor).toFixed(2);
                return `유량: ${displayFlow} ${getFlowLabel()}, 양정: ${ctx.parsed.y} m`;
              }
            }
          }
        },
        scales: {
          x: {
            type: 'linear',
            title: {
              display: true,
              text: `유량 (${getFlowLabel()})`,
              color: '#000000'
            },
            min: bounds.xMin,
            max: bounds.xMax,
            grid: { display: false },
            ticks: {
              color: '#000000',
              callback: function(value) {
                const unit = getFlowUnit();
                const factor = FLOW_TO_M3H[unit];
                return (value / factor).toFixed(0);
              }
            }
          },
          y: {
            title: {
              display: true,
              text: '양정 (m)',
              color: '#000000'
            },
            min: bounds.yMin,
            max: bounds.yMax,
            grid: { display: false },
            ticks: {
              stepSize: 10,
              color: '#000000'
            }
          }
        }
      },
      plugins: [whiteBackgroundPlugin, customGridPlugin, curveLabelPlugin]
    });
  } else {
    chart.data.datasets = datasets;
    chart.options.plugins.legend.display = false;
    chart.options.scales.x.title.text = `유량 (${getFlowLabel()})`;
    chart.options.scales.x.min = bounds.xMin;
    chart.options.scales.x.max = bounds.xMax;
    chart.options.scales.y.min = bounds.yMin;
    chart.options.scales.y.max = bounds.yMax;
    chart.options.scales.x.ticks.callback = function(value) {
      const unit = getFlowUnit();
      const factor = FLOW_TO_M3H[unit];
      return (value / factor).toFixed(0);
    };
    chart.update();
  }
}

const PX_PER_CM = 96 / 2.54;

function downloadPng() {
  if (!chart) return;
  const widthCm = parseFloat(document.getElementById('exportWidthCm')?.value) || 15;
  const heightCm = parseFloat(document.getElementById('exportHeightCm')?.value) || 10;
  const widthPx = Math.round(widthCm * PX_PER_CM);
  const heightPx = Math.round(heightCm * PX_PER_CM);
  const fontScale = chart.height / heightPx;

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  canvas.style.position = 'absolute';
  canvas.style.left = '-9999px';
  canvas.style.top = '0';
  document.body.appendChild(canvas);

  const bounds = chart.options.scales?.x?.min != null
    ? { xMin: chart.options.scales.x.min, xMax: chart.options.scales.x.max, yMin: chart.options.scales.y.min, yMax: chart.options.scales.y.max }
    : { xMin: 0, xMax: 100, yMin: 0, yMax: MAX_HEAD };

  const fontSize = Math.max(6, Math.min(24, Math.round(12 * fontScale)));
  const tempChart = new Chart(canvas, {
    type: 'line',
    data: JSON.parse(JSON.stringify(chart.data)),
    options: {
      responsive: false,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false }
      },
      scales: {
        x: {
          type: 'linear',
          title: {
            display: true,
            text: chart.options.scales.x.title.text,
            color: '#000000',
            font: { size: fontSize }
          },
          min: bounds.xMin,
          max: bounds.xMax,
          grid: { display: false },
          ticks: {
            color: '#000000',
            font: { size: fontSize },
            callback: chart.options.scales.x.ticks.callback
          }
        },
        y: {
          title: {
            display: true,
            text: '양정 (m)',
            color: '#000000',
            font: { size: fontSize }
          },
          min: bounds.yMin,
          max: bounds.yMax,
          grid: { display: false },
          ticks: {
            stepSize: 10,
            color: '#000000',
            font: { size: fontSize }
          }
        }
      }
    },
    plugins: [whiteBackgroundPlugin, customGridPlugin, createCurveLabelPlugin(fontSize)]
  });

  try {
    tempChart.update('none');
    const url = tempChart.toBase64Image('image/png');
    const link = document.createElement('a');
    link.download = `performance-curve-${Date.now()}.png`;
    link.href = url;
    link.click();
  } finally {
    tempChart.destroy();
    if (canvas.parentNode) document.body.removeChild(canvas);
  }
}

// Service Worker 등록 (네트워크 우선)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// 초기화
function init() {
  buildTable();

  document.getElementById('flowUnit')?.addEventListener('change', () => {
    updateFlowPlaceholders();
    if (chart) {
      chart.options.scales.x.title.text = `유량 (${getFlowLabel()})`;
      chart.options.scales.x.ticks.callback = function(value) {
        const unit = getFlowUnit();
        const factor = FLOW_TO_M3H[unit];
        return (value / factor).toFixed(0);
      };
      chart.update();
    }
  });

  generateChartBtn.addEventListener('click', updateChart);
  downloadPngBtn.addEventListener('click', downloadPng);
  document.getElementById('resetData')?.addEventListener('click', resetData);
}

function resetData() {
  pointsContainer.querySelectorAll('input[data-type="label"]').forEach((input) => { input.value = ''; });
  pointsContainer.querySelectorAll('input[data-type="head"]').forEach((input) => { input.value = ''; });
  pointsContainer.querySelectorAll('input[data-type="flow"]').forEach((input) => { input.value = ''; });
  pointsContainer.querySelectorAll('.color-trigger').forEach((btn) => {
    btn.dataset.color = DEFAULT_COLOR;
    btn.style.backgroundColor = DEFAULT_COLOR;
  });
  pointsContainer.querySelectorAll('.color-option').forEach((opt) => {
    opt.classList.toggle('selected', opt.dataset.color === DEFAULT_COLOR);
  });
  closeAllColorGrids();
  if (chart) updateChart();
}

init();
