// Shows the marquee art of whatever game is selected (or playing) on the main screen.
  const box = document.getElementById('m'), img = box.querySelector('img'), t = box.querySelector('.t');
  window.arcade.on('marquee', ({ file, title }) => {
    if (file) { img.src = 'media://marquee/' + encodeURIComponent(file); box.classList.add('has'); }
    else { img.removeAttribute('src'); box.classList.remove('has'); t.textContent = title || 'ARCADE'; }
  });
