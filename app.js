(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const input = $('folder');
  const status = $('progress');
  const cancel = $('cancel');
  const clear = $('clear');
  const result = $('result');
  const number = new Intl.NumberFormat('zh-CN');
  const day = 24 * 60 * 60 * 1000;
  let generation = 0;

  function sizeLabel(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / 1024 ** index;
    return `${index === 0 ? number.format(value) : number.format(Math.round(value * 100) / 100)} ${units[index]}`;
  }

  function extension(name) {
    const pos = name.lastIndexOf('.');
    if (pos <= 0 || pos === name.length - 1) return '无扩展名';
    const ext = name.slice(pos).toLowerCase();
    return ext.length > 32 ? '超长扩展名' : ext;
  }

  function textNode(tag, text, className) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
  }

  function dateLabel(value) {
    if (!Number.isFinite(value) || !Number.isFinite(new Date(value).getTime())) return '未知';
    return new Date(value).toLocaleDateString('zh-CN', {year: 'numeric', month: '2-digit', day: '2-digit'});
  }

  function makeSummary(files, now) {
    return {files, count: 0, total: 0, max: 0, top: [], types: new Map(), overflowTypes: false,
      ages: [0, 0, 0, 0, 0], now, root: ''};
  }

  function addFile(summary, file) {
    const bytes = Number(file.size);
    const modified = Number(file.lastModified);
    const path = file.webkitRelativePath || file.name;
    if (!summary.root && file.webkitRelativePath) summary.root = file.webkitRelativePath.split('/')[0];
    summary.count++;
    summary.total += bytes;
    summary.max = Math.max(summary.max, bytes);
    const ext = extension(file.name);
    let key = ext;
    if (!summary.types.has(ext) && summary.types.size >= 1000) {
      key = '其他扩展名';
      summary.overflowTypes = true;
    }
    summary.types.set(key, (summary.types.get(key) || 0) + 1);
    const delta = summary.now - modified;
    if (!Number.isFinite(modified) || !Number.isFinite(new Date(modified).getTime())) summary.ages[4]++;
    else if (delta < 0) summary.ages[3]++;
    else if (delta < 30 * day) summary.ages[0]++;
    else if (delta < 365 * day) summary.ages[1]++;
    else summary.ages[2]++;
    if (summary.top.length < 10 || bytes > summary.top[summary.top.length - 1].size) {
      summary.top.push({path, size: bytes, modified});
      summary.top.sort((a, b) => b.size - a.size);
      if (summary.top.length > 10) summary.top.pop();
    }
  }

  function render(summary) {
    $('folder-name').textContent = summary.root ? `所选文件夹：${summary.root}` : '所选文件夹';
    $('count').textContent = number.format(summary.count);
    $('total').textContent = sizeLabel(summary.total);
    $('old').textContent = number.format(summary.ages[2]);
    $('largest').textContent = sizeLabel(summary.max);

    const types = $('types');
    types.replaceChildren();
    const sorted = [...summary.types.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    for (const [name, count] of sorted.slice(0, 8)) {
      const li = document.createElement('li');
      li.className = 'bar-row';
      const label = document.createElement('div');
      label.className = 'bar-label';
      label.append(textNode('span', name), textNode('span', `${number.format(count)} 个 · ${(count * 100 / summary.count).toFixed(1)}%`));
      const track = document.createElement('div');
      track.className = 'track';
      track.setAttribute('aria-hidden', 'true');
      const fill = document.createElement('div');
      fill.className = 'fill';
      fill.style.width = `${Math.max(0, Math.min(100, count * 100 / summary.count))}%`;
      track.append(fill); li.append(label, track); types.append(li);
    }
    $('type-note').textContent = summary.overflowTypes ? '扩展名种类较多，超过前 1000 种的新类型合并为“其他扩展名”。' : '';

    const ageLabels = ['近 30 天', '30 天至不足一年', '一年及以上', '日期晚于现在', '日期未知'];
    const ages = $('ages');
    ages.replaceChildren();
    ageLabels.forEach((label, i) => {
      const li = document.createElement('li');
      li.append(textNode('span', label), textNode('strong', `${number.format(summary.ages[i])} 个`));
      ages.append(li);
    });
    const tbody = $('largest-files');
    tbody.replaceChildren();
    for (const entry of summary.top) {
      const row = document.createElement('tr');
      row.append(textNode('td', entry.path), textNode('td', sizeLabel(entry.size)), textNode('td', dateLabel(entry.modified)));
      tbody.append(row);
    }
    result.hidden = false;
  }

  function reset(message) {
    generation++;
    input.value = '';
    result.hidden = true;
    cancel.hidden = true;
    clear.hidden = true;
    status.textContent = message;
  }

  input.addEventListener('click', () => { input.value = ''; });
  clear.addEventListener('click', () => reset('已清除当前结果。'));
  cancel.addEventListener('click', () => reset('已停止分析，未保留结果。'));
  input.addEventListener('change', () => {
    const files = input.files;
    if (!files || !files.length) {
      reset('没有收到文件。空文件夹不会出现在文件列表中。');
      return;
    }
    const run = ++generation;
    const summary = makeSummary(files, Date.now());
    result.hidden = true;
    clear.hidden = true;
    cancel.hidden = false;
    status.textContent = `正在分析 0 / ${number.format(files.length)} 个文件…`;
    let lastUpdate = 0;
    function chunk() {
      if (run !== generation) return;
      try {
        const end = Math.min(summary.count + 300, files.length);
        while (summary.count < end) addFile(summary, files[summary.count]);
        if (summary.count < files.length) {
          if (Date.now() - lastUpdate >= 500) {
            status.textContent = `正在分析 ${number.format(summary.count)} / ${number.format(files.length)} 个文件…`;
            lastUpdate = Date.now();
          }
          setTimeout(chunk, 0);
        } else {
          render(summary);
          cancel.hidden = true;
          clear.hidden = false;
          status.textContent = `分析完成，共 ${number.format(summary.count)} 个文件。`;
        }
      } catch (error) {
        reset('分析中断。请尝试选择较小的文件夹，或更换浏览器。');
      }
    }
    setTimeout(chunk, 0);
  });
  if (!('webkitdirectory' in input)) {
    input.disabled = true;
    status.textContent = '当前浏览器可能不支持选择文件夹。建议使用新版 Chrome 或 Edge。';
  }
})();
