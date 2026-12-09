/* Dashboard charts (Chart.js is vendored locally). */
(function () {
  'use strict';

  var dataElement = document.getElementById('dashboard-chart-data');
  if (!dataElement || !window.Chart) return;

  var data;
  try {
    data = JSON.parse(dataElement.textContent);
  } catch (error) {
    return;
  }

  Chart.defaults.font.family = '"Segoe UI", "Inter", -apple-system, Roboto, Arial, sans-serif';
  Chart.defaults.color = '#64748b';
  Chart.defaults.font.size = 11.5;

  var total = (data.statuses.values || []).reduce(function (sum, value) { return sum + Number(value || 0); }, 0);

  var centreText = {
    id: 'centreText',
    afterDraw: function (chart) {
      var ctx = chart.ctx;
      var area = chart.chartArea;
      if (!area) return;
      var x = (area.left + area.right) / 2;
      var y = (area.top + area.bottom) / 2;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#002147';
      ctx.font = '700 26px "Segoe UI", sans-serif';
      ctx.fillText(String(total), x, y - 8);
      ctx.fillStyle = '#64748b';
      ctx.font = '600 10px "Segoe UI", sans-serif';
      ctx.fillText('CERTIFICATES', x, y + 16);
      ctx.restore();
    }
  };

  var statusCanvas = document.getElementById('statusChart');
  if (statusCanvas && total > 0) {
    new Chart(statusCanvas, {
      type: 'doughnut',
      data: {
        labels: data.statuses.labels,
        datasets: [{
          data: data.statuses.values,
          backgroundColor: data.statuses.colors,
          borderColor: '#ffffff',
          borderWidth: 3,
          hoverOffset: 6
        }]
      },
      options: {
        cutout: '70%',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: 'bottom',
            labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, padding: 16, font: { size: 11.5 } }
          },
          tooltip: {
            backgroundColor: '#002147',
            padding: 10,
            callbacks: {
              label: function (context) { return ' ' + context.label + ': ' + context.formattedValue; }
            }
          }
        }
      },
      plugins: [centreText]
    });
  } else if (statusCanvas) {
    var wrap = statusCanvas.parentElement;
    wrap.innerHTML = '<div class="empty-state py-4"><div class="empty-icon"><i class="bi bi-pie-chart"></i></div><h3>No certificates yet</h3><p>Add your first certificate to see the status breakdown.</p></div>';
  }

  var monthlyCanvas = document.getElementById('monthlyChart');
  if (monthlyCanvas) {
    var ctx = monthlyCanvas.getContext('2d');
    var gradient = ctx.createLinearGradient(0, 0, 0, 240);
    gradient.addColorStop(0, 'rgba(253, 200, 0, 0.95)');
    gradient.addColorStop(1, 'rgba(0, 56, 168, 0.8)');

    new Chart(monthlyCanvas, {
      type: 'bar',
      data: {
        labels: data.monthly.labels,
        datasets: [{
          label: 'Expiring certificates',
          data: data.monthly.values,
          backgroundColor: gradient,
          borderRadius: 7,
          maxBarThickness: 42
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#002147',
            padding: 10,
            callbacks: {
              label: function (context) { return ' ' + context.formattedValue + ' certificate(s) expiring'; }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { font: { size: 10.5 } }
          },
          y: {
            beginAtZero: true,
            ticks: { precision: 0, font: { size: 10.5 } },
            grid: { color: 'rgba(148, 163, 184, 0.16)' },
            border: { display: false }
          }
        }
      }
    });
  }
})();
