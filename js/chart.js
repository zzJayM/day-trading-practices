/* global LightweightCharts */

function formatEtClock(time) {
  const seconds = typeof time === "number" ? time : Date.UTC(time.year, time.month - 1, time.day) / 1000;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(seconds * 1000));
}

export function createReplayChart(container) {
  const chart = LightweightCharts.createChart(container, {
    layout: {
      background: { color: "#10161d" },
      textColor: "#c5d0dc",
      fontFamily: "ui-sans-serif, system-ui, sans-serif",
    },
    grid: {
      vertLines: { color: "#1c2630" },
      horzLines: { color: "#1c2630" },
    },
    rightPriceScale: { borderColor: "#2a3846" },
    timeScale: {
      borderColor: "#2a3846",
      timeVisible: true,
      secondsVisible: false,
      barSpacing: 8,
      rightOffset: 4,
      tickMarkFormatter: (time) => formatEtClock(time),
    },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    localization: {
      timeFormatter: (time) => formatEtClock(time),
    },
  });

  const candles = chart.addCandlestickSeries({
    upColor: "#1f9d6a",
    downColor: "#d4534a",
    borderVisible: false,
    wickUpColor: "#1f9d6a",
    wickDownColor: "#d4534a",
  });

  const volume = chart.addHistogramSeries({
    priceFormat: { type: "volume" },
    priceScaleId: "volume",
    lastValueVisible: false,
    priceLineVisible: false,
  });
  chart.priceScale("volume").applyOptions({
    scaleMargins: { top: 0.82, bottom: 0 },
  });

  const stopLine = candles.createPriceLine({
    price: 0,
    color: "#d4534a",
    lineWidth: 1,
    lineStyle: LightweightCharts.LineStyle.Dashed,
    axisLabelVisible: true,
    title: "Stop",
  });
  const targetLine = candles.createPriceLine({
    price: 0,
    color: "#1f9d6a",
    lineWidth: 1,
    lineStyle: LightweightCharts.LineStyle.Dashed,
    axisLabelVisible: true,
    title: "Target",
  });
  stopLine.applyOptions({ lineVisible: false, axisLabelVisible: false });
  targetLine.applyOptions({ lineVisible: false, axisLabelVisible: false });

  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width > 0 && height > 0) chart.applyOptions({ width, height });
  }

  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  function candlePoint(bar) {
    return {
      time: bar.time,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    };
  }

  function volumePoint(bar) {
    return {
      time: bar.time,
      value: bar.volume,
      color: bar.close >= bar.open ? "rgba(31,157,106,0.45)" : "rgba(212,83,74,0.45)",
    };
  }

  return {
    setVisibleBars(bars) {
      candles.setData(bars.map(candlePoint));
      volume.setData(bars.map(volumePoint));
      chart.timeScale().applyOptions({ barSpacing: bars.length < 8 ? 18 : 8 });
      chart.timeScale().fitContent();
    },
    appendBar(bar, visibleCount) {
      candles.update(candlePoint(bar));
      volume.update(volumePoint(bar));
      chart.timeScale().applyOptions({ barSpacing: visibleCount < 8 ? 18 : 8 });
      chart.timeScale().fitContent();
    },
    setMarkers(markers) {
      candles.setMarkers(markers);
    },
    setProtectiveLevels(stop, target) {
      if (stop == null) {
        stopLine.applyOptions({ lineVisible: false, axisLabelVisible: false });
      } else {
        stopLine.applyOptions({
          price: stop,
          lineVisible: true,
          axisLabelVisible: true,
        });
      }
      if (target == null) {
        targetLine.applyOptions({ lineVisible: false, axisLabelVisible: false });
      } else {
        targetLine.applyOptions({
          price: target,
          lineVisible: true,
          axisLabelVisible: true,
        });
      }
    },
    destroy() {
      observer.disconnect();
      chart.remove();
    },
  };
}

export function markersFromTrades(trades, position) {
  const markers = [];
  for (const trade of trades) {
    markers.push({
      time: Math.floor(new Date(trade.entryTime).getTime() / 1000),
      position: trade.side === "long" ? "belowBar" : "aboveBar",
      color: trade.side === "long" ? "#1f9d6a" : "#d4534a",
      shape: trade.side === "long" ? "arrowUp" : "arrowDown",
      text: trade.side === "long" ? "Buy" : "Short",
    });
    markers.push({
      time: Math.floor(new Date(trade.exitTime).getTime() / 1000),
      position: trade.side === "long" ? "aboveBar" : "belowBar",
      color: "#d7c27a",
      shape: "circle",
      text: trade.reason === "stop" ? "Stop" : trade.reason === "target" ? "Target" : "Exit",
    });
  }
  if (position) {
    markers.push({
      time: Math.floor(new Date(position.entryTime).getTime() / 1000),
      position: position.side === "long" ? "belowBar" : "aboveBar",
      color: position.side === "long" ? "#1f9d6a" : "#d4534a",
      shape: position.side === "long" ? "arrowUp" : "arrowDown",
      text: position.side === "long" ? "Buy" : "Short",
    });
  }
  return markers.sort((a, b) => a.time - b.time);
}
