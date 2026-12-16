const emptyPreview = new URLSearchParams(location.search).get('view') === 'empty';
document.querySelector('#empty').hidden = !emptyPreview;
document.querySelector('#dashboard').hidden = emptyPreview;
