function itemFields(root, {categories, styles}) {
  const name = $('[name=name]', root);
  const category = $('select[name=category]', root);
  const style = $('select[name=style]', root);
  const output = $('output', root);
  for (const [select, values] of [[category, categories], [style, styles]]) {
    for (const value of values) select.add(new Option(value, value));
  }
  const palette = $('.palette', root);
  for (const value of 'Black White Gray Beige Brown Blue Navy Green Red Pink Purple Yellow Orange Multicolor'.split(' ')) {
    const input = Object.assign(document.createElement('input'), {type:'radio', name:'color', value, title:value, required:true});
    input.setAttribute('aria-label', value);
    palette.append(input);
  }
  palette.onchange = event => { output.value = event.target.value; };
  const seasons = $('.choices', root);
  for (const value of ['Summer','Spring','Winter','Fall']) {
    const label = document.createElement('label');
    label.className = 'chip';
    label.append(Object.assign(document.createElement('input'), {type:'checkbox', name:'season', value}), value);
    seasons.append(label);
  }
  function emptyFields() {
    return ['name','category','style','color','season'].filter(field=>
      !all('[name='+field+']',root).some(el=>el.matches('[type=checkbox],[type=radio]') ? el.checked : el.value.trim()));
  }
  return {
    emptyFields,
    reset() {
      this.load({name:'',category:'',style:''});
    },
    suggest(values, requested) {
      let filled = 0;
      for (const field of emptyFields()) {
        if (!requested.includes(field)) continue;
        const value = values[field];
        if (field==='name' && typeof value==='string' && value.trim() && value.length<=80) {
          name.value = value.trim();
        } else if (field==='category' && categories.includes(value)) {
          category.value = value;
        } else if (field==='style' && styles.includes(value)) {
          style.value = value;
        } else if (field==='color') {
          const color = all('input',palette).find(el=>el.value===value);
          if (!color) continue;
          color.checked = true;
          output.value = color.value;
        } else if (field==='season' && Array.isArray(value)) {
          const matches = all('input',seasons).filter(el=>value.includes(el.value));
          if (!matches.length) continue;
          for (const el of matches) el.checked = true;
        } else continue;
        filled++;
      }
      return filled;
    },
    load(item) {
      name.value = item.name;
      category.value = item.category;
      style.value = item.style;
      for (const input of all('input', palette)) input.checked = input.value === item.color;
      output.value = $(':checked', palette)?.value || '';
      const selected = (item.season || '').split(/,\s*/);
      for (const input of all('input', seasons)) input.checked = selected.includes(input.value);
    },
    read() {
      const fields = {
        name:name.value.trim(), category:category.value, style:style.value,
        color:$(':checked', palette)?.value,
        season:all(':checked', seasons).map(input=>input.value).join(', ')
      };
      if (Object.values(fields).some(value=>!value))
        throw Error('Enter a name and select a category, color, style and at least one season.');
      return fields;
    }
  };
}
