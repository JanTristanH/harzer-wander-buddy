// Dark counterparts of light values that are not part of AppColors/BuddyColors. The light design
// has many similar shades; here they come together in a few roles. A screen passes its light value
// and its use, `colors.ink('#445244')`, and keeps exactly that value in the light design.

const text = '#e8ede3';
const soft = '#d3dccf';
const muted = '#a9b7a6';
const disabled = '#8a978a';
const green = '#8cc59b';
const onAction = '#12241a';
const red = '#f2a999';
const amber = '#dcc08a';
const blue = '#9cc3f2';
const purple = '#cdb8ee';

/** Text and icons. */
export const DarkInk = {
  '#000000': text, '#111111': text, '#1e2a1e': text, '#233023': text, '#283b2e': text, '#3d2a15': text, '#59483f': soft,
  '#2e3a2e': soft, '#3c513d': soft, '#3e483c': soft, '#445244': soft, '#42664d': soft,
  '#496149': muted, '#596553': muted, '#5a675a': muted, '#5c6a5d': muted, '#5c745f': muted, '#637062': muted,
  '#64705f': muted, '#655d4a': muted, '#666b62': muted, '#667466': muted, '#6b7a6b': muted, '#6d7d6e': muted,
  '#778277': disabled, '#879287': disabled, '#8b957f': disabled, '#98a398': disabled, '#a5aaa2': disabled,
  '#1e563d': green, '#214d36': green, '#2e6b4b': green, '#315b43': green,
  '#fff': onAction, '#ffffff': onAction, '#f5f3ee': onAction,
  '#8a2d1f': red, '#8a3d2f': red, '#8a4b43': red, '#9a3c30': red, '#a33d2f': red,
  '#6f5e40': amber, '#71592f': amber, '#75400d': amber, '#7a6a4a': amber, '#7f6a43': amber, '#805f12': amber,
  '#824616': amber, '#b56928': amber,
  '#2f7dd7': blue, '#3a4f84': blue,
  '#4c3769': purple, '#5b3285': purple, '#5f5469': purple, '#695479': purple, '#7851a9': purple,
  '#a4b5a0': '#5d6b5f', '#c7d2c3': '#46524a',
  '#11100d': text, '#183d2b': text, '#20291f': text, '#21382b': text, '#244c36': text, '#263127': text,
  '#2f3f2f': text, '#354535': soft, '#365444': soft, '#36503c': soft, '#374337': soft, '#3d4a3d': soft,
  '#496850': muted, '#4a574a': muted, '#4d5d4d': muted, '#4d604f': muted, '#4f5a49': muted, '#525c55': muted, '#526452': muted,
  '#596a4d': muted, '#5a6655': muted, '#5d6b5d': muted, '#5d6f5d': muted, '#5f6e5f': muted, '#5f6f5f': muted, '#61705f': muted,
  '#627262': muted, '#647064': muted, '#64725e': muted, '#657464': muted, '#667566': muted, '#697361': muted, '#6c7666': muted,
  '#788777': muted, '#788779': muted, '#7b8776': muted, '#7b8972': muted, '#8a968a': disabled,
  '#2f6d49': green, '#41664a': green, '#4d6d56': green, '#dfe9dd': '#244534',
  '#5e3a33': red, '#6d2f2a': red, '#734236': red, '#8a4a42': red, '#932f29': red, '#9a3333': red, '#9b3024': red,
  '#a12b25': red, '#a13e2e': red, '#a13e36': red, '#a33226': red, '#ac3427': red,
  '#615d4c': amber, '#6b4d14': amber, '#6b4d31': amber, '#6b5a35': amber, '#786442': amber, '#7d5f52': amber,
  '#68458f': purple,
  '#233d30': text, '#294d3b': soft, '#7a5f34': amber,
} as const;

const page = '#171c18';
const surface = '#232a24';
const raised = '#2b342c';
const greenTint = '#2a3d2f';
const greenSelected = '#31482f';
const sand = '#3b3a30';
const amberTint = '#40371f';
const redTint = '#472d28';
const blueTint = '#26364a';
const purpleTint = '#352d45';
const inactive = '#363e37';

/** Surfaces. */
export const DarkFill = {
  '#f5f3ee': page,
  '#fff': surface, '#ffffff': surface, '#fffaf0': surface, '#faf8fd': surface, '#f9faf7': surface, '#f2f6e9': surface,
  '#f7f4ed': raised, '#f3f4f1': raised, '#f1f4f1': raised, '#eeeadd': raised, '#eaeeea': raised, '#e8eee5': raised,
  '#e8eee3': raised, '#eef4ee': raised, '#eef7f0': raised, '#e6e8e2': raised, '#e7edde': raised, '#e9ebdf': raised,
  '#edf5ee': greenTint, '#e2eee6': greenTint, '#e0ecdc': greenTint, '#dfe9cc': greenTint, '#dde9de': greenTint,
  '#c6dbb8': greenSelected,
  '#f0e9dd': sand, '#efe6d8': sand, '#e9e2d6': sand, '#f0e5d7': sand, '#f7e8db': sand, '#ddd2bd': sand,
  '#fff0c2': amberTint, '#fff1cc': amberTint, '#fff4d7': amberTint,
  '#f5e2df': redTint, '#fff1ee': redTint,
  '#edf2fc': blueTint, '#e3effc': blueTint,
  '#f0e9f8': purpleTint, '#f2edf8': purpleTint, '#7851a9': purple,
  '#e6e0d4': '#303830', '#ece6db': '#2a312b', '#d5cfbf': '#3a433b',
  '#cfd8cf': inactive, '#e1e0da': inactive, '#e1e1e1': inactive, '#c9c9c2': '#566157', '#7aa287': '#4f6f59',
  '#2e6b4b': green,
  'rgba(46, 107, 75, 0.18)': 'rgba(140, 197, 155, 0.22)', 'rgba(46, 107, 75, 0.25)': 'rgba(140, 197, 155, 0.3)',
  '#f7f5ef': '#1b211c', '#f3efe6': '#181e19', '#f0ebe1': '#151a16', '#faf9f2': page, '#f1eee5': page, '#f8f6f1': page,
  '#fbfaf7': surface, '#fdfcf9': surface, '#faf7f1': surface, '#f6f7f2': surface, '#f8f9f4': surface, '#fffcf3': surface,
  '#ffffffcc': '#262e27e6', '#ffffff99': '#2a332bcc', '#ffffffaa': '#2a332bcc', '#f4f6ed': '#1c231d',
  'rgba(245, 243, 238, 0.72)': 'rgba(23, 28, 24, 0.72)', 'rgba(245, 243, 238, 0.96)': 'rgba(35, 42, 36, 0.96)',
  'rgba(255, 250, 240, 0.94)': 'rgba(35, 42, 36, 0.94)', 'rgba(255, 250, 240, 0.97)': 'rgba(35, 42, 36, 0.97)',
  'rgba(255, 255, 255, 0.75)': 'rgba(35, 42, 36, 0.8)',
  '#e8e7df': raised, '#eee': raised, '#eee9db': raised, '#eef2ea': raised, '#eef2eb': raised, '#eef3ed': raised, '#ecf2ea': raised, '#eceeec': raised,
  '#ebeee5': raised, '#e8eee2': raised, '#e7ebde': raised, '#e7eddc': raised, '#e6eee4': raised, '#e4ebde': raised,
  '#e4e9d9': raised, '#dfe7d8': raised, '#dfe7d4': '#33402f', '#f3f5ee': raised, '#f3f8f4': raised, '#f0f5f0': raised,
  '#f2f0ea': raised, '#f2efe8': raised, '#f6f1e8': raised, '#f6f2ea': raised,
  '#deebe2': greenTint, '#d9e8d3': greenTint, '#e2ecdf': greenTint, '#e5efe7': greenTint, '#e5f1e7': greenTint, '#dde9df': greenTint,
  '#e8dfcf': sand, '#ebe5d7': sand, '#ece7dc': sand, '#eceae2': sand, '#f2ebde': sand, '#f0e7e0': sand, '#f2e6d8': sand,
  'rgba(233, 226, 214, 0.86)': 'rgba(59, 58, 48, 0.86)',
  '#fff6ea': amberTint, '#f8ebe8': redTint, '#fbe9e4': redTint, '#c1a093': '#5e4238', '#caa99b': '#5e4238',
  '#f0eaf7': purpleTint, '#cad6e3': blueTint,
  '#963829': red, '#e7e2d8': '#303830', '#dce1d4': '#465048', '#d5ddd4': '#465048', '#d8ded6': '#465048', '#c7d2c3': '#56655a',
  '#b8c7bb': inactive, '#6f8c79': '#4f6f59',
  '#315b43': green, '#397b52': green, '#41664a': green, 'rgba(46, 107, 75, 0.2)': 'rgba(140, 197, 155, 0.22)',
  '#fffef9': surface, '#e8efdf': greenTint, '#dee8d6': greenSelected, '#f3d9b6': '#5c4a2c',
} as const;

const soften = '#3a443c';
const strong = '#76897a';
const amberLine = '#6b5c3c';

/** Borders and dividers. */
export const DarkLine = {
  '#d3e1d4': soften, '#d5e2d2': soften, '#d7dfd3': soften, '#d9e2d9': soften, '#cad5ca': soften, '#c8d0c8': soften,
  '#e3e6dd': soften, '#e3e9df': soften, '#b9c9a8': soften, '#ffffff': surface,
  '#96a296': strong, '#aebca6': strong,
  '#2e6b4b': green, '#9fc2a8': '#5f8f6c',
  '#e5bb62': amberLine,
  'rgba(255, 255, 255, 0.75)': 'rgba(255, 255, 255, 0.12)',
  'rgba(20, 30, 20, 0.10)': soften, 'rgba(20, 30, 20, 0.12)': soften,
  'rgba(46, 107, 75, 0.22)': 'rgba(140, 197, 155, 0.35)', 'rgba(76, 55, 105, 0.18)': '#54486b',
  '#c3cfc3': soften, '#c4d4bd': soften, '#c7d2c3': soften, '#c8d1bf': soften, '#cfd7cc': soften, '#d6dfd6': soften,
  '#d8d4cc': soften, '#d9dfd4': soften, '#dce2d7': soften, '#ddd6ca': soften, '#e1e4d8': soften, '#e2e6dc': soften,
  '#e3e8e3': soften, '#e4e8e4': soften, '#ece8df': soften, '#d7cfbb': soften, '#dfd6b8': soften, '#dfd6be': soften, '#b7c3ac': soften,
  '#789683': strong, '#7f9373': strong,
  '#165735': green, '#41664a': green,
  '#b19b6e': amberLine, '#efd9b7': amberLine,
  '#9b3024': red, '#b42318': red, '#e3c5bd': '#6b4238', '#e3c8c2': '#6b4238',
  '#b9c9ac': soften, '#c4d3b9': soften, '#d6dec9': soften, '#6a8a65': '#5f8f6c', '#f7f5ef': '#1b211c',
} as const;
