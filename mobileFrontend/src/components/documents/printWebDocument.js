// A separate document ensures the app UI is never included in the browser print job.
export function printWebDocument(html) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    Object.assign(frame.style, { position: 'fixed', left: '-10000px', top: '0', width: '1px', height: '1px', border: '0' });
    const cleanup = () => { clearTimeout(timer); frame.remove(); };
    const fail = error => { cleanup(); reject(error); };
    const timer = setTimeout(() => fail(new Error('Could not load the invoice print preview. Please try again.')), 10000);
    frame.onload = () => {
      clearTimeout(timer);
      try {
        const target = frame.contentWindow;
        if (!target || typeof target.print !== 'function') throw new Error('Printing is unavailable in this browser.');
        target.addEventListener('afterprint', cleanup, { once: true });
        target.focus();
        target.print();
        // Chromium blocks until its print dialog closes; afterprint also handles
        // browsers that return earlier. The operator confirms whether they submitted it.
        resolve();
      } catch (error) { fail(error); }
    };
    frame.onerror = () => fail(new Error('Could not load the invoice print preview.'));
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}
