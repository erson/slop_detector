const $ = (selector) => document.querySelector(selector);
const form = $('form');
const languageName = new Intl.DisplayNames('tr', { type: 'language' });

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const settings = await chrome.storage.sync.get({ disabledHosts: [], passages: true, phrases: true, postModel: true });
const ask = (message) => chrome.tabs.sendMessage(tab.id, message).catch(() => null);
const KINDS = { comment: 'Yorum', quote: 'Alıntı', article: 'Article' };
let host;

function headline({ enabled, report }) {
  if (!enabled) return ['Bu sitede kapalı', 'Taramak için aşağıdan aç.'];
  if (!report) return ['Taranıyor…', ''];
  const { scored, flagged, tooShort, truncated, skipped, otherLanguages, minWords, x } = report;
  if (x?.isPrivate) return ['Bu sayfa okunmuyor', 'Mesajlar, bildirimler ve ayarlar bilerek atlanır.'];
  if (x && !x.posts) {
    return ['Gönderi bulunamadı', 'Gönderiler görünüyorsa X sayfa yapısını değiştirmiş olabilir. Eklentinin güncellenmesi gerekir.'];
  }
  const notes = [];
  if (tooShort) notes.push(`${tooShort} kısa metin ${minWords} kelimeyi bulmadığı için değerlendirilmedi.`);
  if (truncated) notes.push(`${truncated} uzun metnin yalnızca başı yüklü, değerlendirilmedi. Tamamını açarsan okunur.`);
  if (skipped) {
    const names = otherLanguages.slice(0, 3).map((l) => (l === 'und' ? 'belirlenemeyen dil' : languageName.of(l)));
    notes.push(`${skipped} bölüm İngilizce olmadığı için atlandı (${names.join(', ')}).`);
  }
  if (flagged.length) {
    return [`AI üslubu taşıyan ${x ? 'gönderiler' : 'bölümler'} var`, `${scored} İngilizce ${x ? 'metinden' : 'bölümden'} ${flagged.length} tanesi işaretlendi.`, ...notes];
  }
  if (!scored) {
    if (truncated > tooShort + skipped) return ['Metinlerin yalnızca başı yüklü', ...notes];
    if (tooShort > skipped) return ['Metinler değerlendirmek için kısa', ...notes];
    if (skipped) return ['Metinler İngilizce değil', ...notes];
    return ['Değerlendirilecek metin yok', 'En az 45 kelimelik İngilizce bir bölüm gerekiyor.'];
  }
  // A miss is not a clean bill: the model catches few AI-written social posts.
  return ['Güçlü AI sinyali bulunmadı', `${scored} İngilizce ${x ? 'metin' : 'bölüm'} tarandı. Bu, insan yazdı demek değildir.`, ...notes];
}

function render(state) {
  if (!state) {
    $('#verdict').textContent = 'Bu sayfa taranamıyor';
    $('#detail').textContent = 'Eklentiyi yeni yüklediysen sayfayı yenile. Chrome’un kendi sayfaları taranamaz.';
    $('#site').hidden = true;
    return;
  }
  host = state.host;
  $('#site span').textContent = `${host} sitesinde tara`;
  form.site.checked = state.enabled;
  $('#post-model').hidden = !state.onX;
  $('#caveat').hidden = !(state.report?.x?.postModel && state.report.scored);
  const [title, ...details] = headline(state);
  const flagged = state.report?.flagged ?? [];
  const phrases = state.report?.phrases ?? [];
  $('#verdict').textContent = title;
  $('#verdict').classList.toggle('flagged', flagged.length > 0);
  $('#detail').textContent = details.join('\n');
  $('#passages').hidden = !flagged.length;
  $('#passages ol').replaceChildren(
    ...flagged.map(({ text, kind }, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      if (KINDS[kind]) button.append(Object.assign(document.createElement('b'), { textContent: `${KINDS[kind]}: ` }));
      button.append(`${text}…`);
      button.onclick = () => ask({ type: 'focus', index });
      const item = document.createElement('li');
      item.append(button);
      return item;
    }),
  );
  $('#phrases').hidden = !phrases.length;
  $('#phrases ul').replaceChildren(
    ...phrases.map(([phrase, count]) => {
      const item = document.createElement('li');
      item.textContent = count > 1 ? `${phrase} (${count})` : phrase;
      return item;
    }),
  );
}

async function refresh() {
  const state = await ask({ type: 'report' });
  render(state);
  if (state?.enabled && !state.report) setTimeout(refresh, 300);
}

form.passages.checked = settings.passages;
form.phrases.checked = settings.phrases;
form.postModel.checked = settings.postModel;
form.onchange = async ({ target }) => {
  if (target.name === 'site') {
    const others = settings.disabledHosts.filter((h) => h !== host);
    settings.disabledHosts = target.checked ? others : [...others, host];
    await chrome.storage.sync.set({ disabledHosts: settings.disabledHosts });
  } else {
    await chrome.storage.sync.set({ [target.name]: target.checked });
  }
  setTimeout(refresh, 100);
};
refresh();
