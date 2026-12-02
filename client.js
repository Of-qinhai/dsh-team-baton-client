/**
 * Baton inbox. All task text is rendered as text; approvals remain explicit UI actions.
 * CSS is scoped and installed with the plugin lifetime so the bundle needs no build.
 */
window.__ModuleLoader__.load({
  id: '@ohmynpm/dsh-baton',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } = React
    const API = '/api/baton'
    const CSS = `
.bt-count{display:inline-flex;align-items:center;justify-content:center;min-width:1.125rem;min-height:1.125rem;padding:0 .375rem;border-radius:.375rem;background:#dcece3;color:#315c48;font-size:var(--bt-text-2xs);font-weight:700;line-height:1.35}
html[data-baton-attention] button[aria-label="接力"]>span+span::after{content:var(--baton-attention);display:inline-flex;align-items:center;justify-content:center;min-width:1.125rem;min-height:1.125rem;padding:0 .375rem;margin-left:.4375rem;border-radius:.375rem;background:#dcece3;color:#315c48;font-size:var(--bt-text-2xs);font-weight:700;line-height:1.35}
.bt-panel-page{height:100%;min-height:0;width:100%;min-width:0;flex:1 1 auto;align-self:stretch;display:flex;container-type:inline-size;background:var(--dsw-alias-bg,transparent);overflow:hidden}
.bt-shell.bt-embedded{width:100%;height:100%;min-height:0;max-height:none;flex:1 1 auto;align-self:stretch;border:0;border-radius:0;box-shadow:none;animation:none}
.bt-nav-icon{position:relative;display:flex;align-items:center;justify-content:center;flex:none}
.bt-nav-icon .bt-icon{width:100%;height:100%}

.bt-icon-button.copied,.bt-button.copied{color:#315c48;background:var(--bt-tint)}
.bt-combo{position:relative}
.bt-combo-menu{position:absolute;z-index:8;left:0;right:0;top:calc(100% + 4px);max-height:190px;overflow:auto;padding:4px;border:1px solid var(--bt-line);border-radius:8px;background:var(--bt-bg);box-shadow:0 12px 30px rgb(12 30 21 / 14%)}
.bt-combo-option{display:flex;align-items:baseline;gap:8px;width:100%;padding:7px 8px;border:0;border-radius:6px;background:transparent;color:var(--bt-fg);text-align:left;font-size:var(--bt-text-sm)}
.bt-combo-option:hover,.bt-combo-option.active{background:var(--bt-tint)}
.bt-combo-key{font-weight:650}
.bt-combo-label{color:var(--bt-muted);font-size:var(--bt-text-xs)}
.bt-backdrop{position:fixed;inset:0;z-index:100;background:rgb(17 28 23 / 30%);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:36px;pointer-events:auto;animation:bt-fade .18s ease}
.bt-shell{--bt-bg:var(--dsw-alias-bg-elevated,#fff);--bt-fg:var(--dsw-alias-fg,#25372f);--bt-soft:color-mix(in srgb,var(--bt-bg) 96%,var(--bt-fg));--bt-muted:color-mix(in srgb,var(--bt-fg) 65%,var(--bt-bg));--bt-line:color-mix(in srgb,var(--bt-fg) 10%,var(--bt-bg));--bt-accent:color-mix(in srgb,#4f7e60 60%,var(--bt-fg));--bt-action:#315f4d;--bt-tint:color-mix(in srgb,#6da084 12%,var(--bt-bg));--bt-text-2xs:.6875rem;--bt-text-xs:.75rem;--bt-text-sm:.8125rem;--bt-text-md:.875rem;--bt-text-lg:1.125rem;--bt-text-xl:1.25rem;--bt-text-2xl:1.375rem;color:var(--bt-fg);background:var(--bt-bg);font-family:'Avenir Next','PingFang SC','Noto Sans SC',sans-serif;font-size:var(--bt-text-sm);line-height:1.5;width:min(1120px,100%);height:min(770px,calc(100dvh - 72px));min-height:360px;display:flex;flex-direction:column;border:1px solid var(--bt-line);border-radius:14px;box-shadow:0 36px 100px rgb(12 30 21 / 24%),0 2px 8px rgb(12 30 21 / 8%);overflow:hidden;isolation:isolate;animation:bt-enter .22s ease}
.bt-shell *{box-sizing:border-box}
.bt-shell button,.bt-shell input,.bt-shell select,.bt-shell textarea{font:inherit}
.bt-shell button{cursor:pointer}
.bt-shell button:disabled{cursor:not-allowed;opacity:.45}
.bt-shell button:focus-visible,.bt-shell input:focus-visible,.bt-shell select:focus-visible,.bt-shell textarea:focus-visible{outline:2px solid color-mix(in srgb,#72a88b 50%,transparent);outline-offset:2px}
.bt-shell button{transition:background .15s ease,color .15s ease,transform .15s ease}
.bt-shell button:active:not(:disabled){transform:translateY(1px)}
.bt-icon{width:17px;height:17px;flex:none;vertical-align:middle}
.bt-topbar{height:auto;min-height:56px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 18px;border-bottom:1px solid var(--bt-line)}
.bt-brand{display:flex;align-items:center;gap:9px}
.bt-mark{width:30px;height:30px;position:relative;display:block;flex:none}
.bt-mark:before,.bt-mark:after{content:'';position:absolute;width:9px;height:24px;background:#315f4d;border-radius:4px;transform:rotate(31deg)}
.bt-mark:before{left:5px;top:0}.bt-mark:after{left:17px;top:7px;background:#84a68e}
.bt-wordmark{font-size:var(--bt-text-lg);letter-spacing:-.7px;font-weight:750}
.bt-wordmark small{font-size:var(--bt-text-xs);font-weight:500;letter-spacing:1.4px;margin-left:10px;color:var(--bt-muted)}
.bt-top-actions{display:flex;align-items:center;gap:10px}
.bt-shell.bt-embedded .bt-topbar{-webkit-app-region:drag;user-select:none}
.bt-shell.bt-embedded .bt-topbar button,.bt-shell.bt-embedded .bt-topbar a,.bt-shell.bt-embedded .bt-topbar input,.bt-shell.bt-embedded .bt-topbar select,.bt-shell.bt-embedded .bt-topbar label{-webkit-app-region:no-drag}
.bt-connection{font-size:var(--bt-text-xs);color:var(--bt-muted);display:flex;align-items:center;gap:6px}
.bt-dot{width:6px;height:6px;border-radius:50%;background:#a9ada9;flex:none}
.bt-dot.online{background:#639878;box-shadow:0 0 0 3px color-mix(in srgb,#83b393 13%,transparent)}
.bt-divider{height:17px;width:1px;background:var(--bt-line)}
.bt-icon-button{display:inline-flex;align-items:center;justify-content:center;background:transparent;border:0;color:var(--bt-muted);border-radius:7px;width:29px;height:29px;padding:0}
.bt-icon-button:hover{background:var(--bt-soft);color:var(--bt-fg)}
.bt-body{display:flex;flex:1;min-height:0}
.bt-sidebar{width:188px;flex:none;border-right:1px solid var(--bt-line);background:var(--bt-soft);display:flex;flex-direction:column;padding:16px 10px 10px}
.bt-sidebar.collapsed{width:56px;padding:14px 8px 10px;align-items:center}
.bt-sidebar.collapsed .bt-nav-caption,.bt-sidebar.collapsed .bt-nav,.bt-sidebar.collapsed .bt-sidebar-heading,.bt-sidebar.collapsed .bt-room-list,.bt-sidebar.collapsed .bt-room-actions,.bt-sidebar.collapsed .bt-profile{display:none}
.bt-nav-heading{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px}
.bt-nav-heading .bt-nav-caption{margin:0}
.bt-nav-heading .bt-icon{width:15px;height:15px}
.bt-nav-caption{font-size:var(--bt-text-2xs);letter-spacing:1.6px;color:var(--bt-muted);font-weight:650;padding:0 12px;margin-bottom:12px}
.bt-nav{display:flex;align-items:center;gap:8px;width:100%;border:0;color:var(--bt-muted);background:transparent;padding:8px 10px;border-radius:.5rem;text-align:left;min-height:2.125rem}
.bt-nav.active{background:var(--bt-tint);color:color-mix(in srgb,#537d65 65%,var(--bt-fg));font-weight:650}
.bt-nav .bt-count{margin-left:auto}
.bt-sidebar-heading{display:flex;align-items:center;justify-content:space-between;padding:16px 6px 6px 10px}
.bt-sidebar-heading span{font-size:var(--bt-text-xs);font-weight:650;color:var(--bt-muted)}
.bt-room-list{overflow:auto;flex:1;min-height:40px}
.bt-room-row{display:flex;align-items:center;border-radius:8px;margin:3px 0}
.bt-room-row.active{background:var(--bt-tint)}
.bt-room{display:flex;align-items:center;gap:8px;flex:1;min-width:0;border:0;background:transparent;color:var(--bt-fg);text-align:left;padding:8px 8px 8px 10px}
.bt-room-symbol{color:var(--bt-muted);font-size:1rem;font-weight:400}
.bt-room-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--bt-text-sm)}
.bt-room-meta{color:var(--bt-muted);font-size:var(--bt-text-2xs);margin-top:2px;letter-spacing:.3px;font-variant-numeric:tabular-nums}
.bt-room-row>.bt-icon-button{margin-right:3px;opacity:0}.bt-room-row:hover>.bt-icon-button,.bt-room-row:focus-within>.bt-icon-button{opacity:1}
.bt-room-actions{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 6px 10px}
.bt-button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:2rem;padding:6px 11px;border-radius:.5rem;border:1px solid var(--bt-line);background:var(--bt-bg);color:var(--bt-fg);font-size:var(--bt-text-sm);font-weight:550;white-space:nowrap}
.bt-button:hover:not(:disabled){background:var(--bt-soft)}
.bt-button.primary{background:var(--bt-action);border-color:var(--bt-action);color:#fff;box-shadow:0 2px 4px rgb(30 65 45 / 10%)}
.bt-button.primary:hover:not(:disabled){background:#264c3d}
.bt-button.ghost{background:transparent;border-color:transparent;color:var(--bt-muted)}
.bt-button.ghost.copied{background:var(--bt-tint);color:#315c48}
.bt-button.danger{color:#af4e42;border-color:color-mix(in srgb,#af4e42 20%,var(--bt-bg))}
.bt-button.full{width:100%}
.bt-profile{border-top:1px solid var(--bt-line);display:flex;align-items:center;gap:8px;padding:12px 8px 0}
.bt-avatar{width:1.75rem;height:1.75rem;border-radius:.5rem;display:flex;align-items:center;justify-content:center;flex:none;background:var(--bt-tint);color:var(--bt-accent);font-size:var(--bt-text-xs);font-weight:650}
.bt-profile-name{font-size:var(--bt-text-xs);font-weight:650}.bt-profile-id{font:var(--bt-text-2xs) 'SFMono-Regular',Consolas,monospace;color:var(--bt-muted)}
.bt-workspace{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0}
.bt-page-head{padding:18px 20px 0}
.bt-page-title-row{display:flex;justify-content:space-between;align-items:center;gap:16px}
.bt-page-title{font-size:var(--bt-text-xl);letter-spacing:-.045em;font-weight:650;margin:0;text-wrap:balance}
.bt-page-subtitle{margin:4px 0 14px;color:var(--bt-muted);font-size:var(--bt-text-xs)}
.bt-tabs{display:flex;gap:18px;border-bottom:1px solid var(--bt-line)}
.bt-tab{padding:0 0 10px;background:transparent;border:0;color:var(--bt-muted);position:relative;font-size:var(--bt-text-sm);display:flex;align-items:center;gap:6px}
.bt-tab.active{color:var(--bt-fg);font-weight:650}
.bt-tab.active:after{content:'';height:2px;position:absolute;bottom:-1px;left:0;right:0;background:var(--bt-accent);border-radius:2px}
.bt-tab .bt-count{background:var(--bt-soft);color:var(--bt-muted);min-height:1.125rem;min-width:1.125rem;font-size:var(--bt-text-2xs)}
.bt-message{margin:12px 24px 0;padding:10px 12px;display:flex;gap:8px;align-items:flex-start;border-radius:8px;background:color-mix(in srgb,#b38140 10%,var(--bt-bg));color:var(--bt-fg);font-size:var(--bt-text-xs)}
.bt-message.error{background:color-mix(in srgb,#b65b4c 9%,var(--bt-bg))}
.bt-message.success{background:var(--bt-tint)}.bt-message>.bt-icon-button{margin-left:auto;margin-top:-4px;margin-right:-5px}
.bt-inbox{display:flex;flex:1;min-height:0;margin-top:0}
.bt-task-column{width:286px;flex:none;border-right:1px solid var(--bt-line);display:flex;flex-direction:column;min-height:0}
.bt-list-tools{display:flex;align-items:center;justify-content:space-between;padding:12px 12px 8px;gap:8px}
.bt-search{display:flex;align-items:center;gap:7px;padding:6px 8px;background:var(--bt-soft);border:1px solid transparent;border-radius:7px;min-width:0;flex:1}
.bt-search .bt-icon{width:13px;height:13px;color:var(--bt-muted)}
.bt-search input{min-width:0;width:100%;background:transparent;border:0;outline:0!important;color:var(--bt-fg);font-size:var(--bt-text-xs)}
.bt-filter{border:0;background:transparent;color:var(--bt-muted);font-size:var(--bt-text-2xs);padding:4px 0;flex:none}
.bt-task-list{overflow-y:auto;overflow-x:hidden;flex:1;min-height:0;overscroll-behavior:contain;padding:0 8px 10px;scrollbar-width:thin}
.bt-task{position:relative;border:1px solid transparent;border-radius:.5rem;width:100%;background:transparent;text-align:left;padding:10px 11px;margin-bottom:2px;color:var(--bt-fg)}
.bt-task:hover{background:var(--bt-soft)}
.bt-task.selected{background:var(--bt-tint);border-color:color-mix(in srgb,#6d9f7d 20%,var(--bt-bg))}
.bt-task-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px}
.bt-person{display:flex;align-items:center;gap:7px;min-width:0;color:var(--bt-muted);font-size:var(--bt-text-2xs)}
.bt-person .bt-avatar{width:21px;height:21px;border-radius:7px;font-size:var(--bt-text-2xs)}
.bt-time{font-size:var(--bt-text-2xs);color:var(--bt-muted);white-space:nowrap;font-variant-numeric:tabular-nums}
.bt-task-title{font-size:var(--bt-text-sm);line-height:1.55;font-weight:600;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin:0 0 7px;text-wrap:pretty}
.bt-task-bottom{display:flex;align-items:center;justify-content:space-between;gap:8px}
.bt-task{display:block;cursor:pointer;font:inherit}
.bt-task:focus-visible{outline:3px solid color-mix(in srgb,#72a88b 50%,transparent);outline-offset:-2px}
.bt-task-badges{display:flex;align-items:center;gap:6px;margin-left:auto}
.bt-shell .bt-task-link{border:0;border-radius:4px;background:transparent;color:var(--bt-muted);font-size:var(--bt-text-2xs);font-weight:400;line-height:1.4;padding:3px 5px;white-space:nowrap}
.bt-task-actions{display:flex;align-items:center;gap:3px;flex:none}
.bt-task-actions .bt-icon-button{width:24px;height:24px}
.bt-task-actions .bt-icon{width:13px;height:13px}
.bt-task-meta{display:flex;align-items:center;justify-content:space-between;gap:4px}
.bt-delete-note{font-size:var(--bt-text-2xs);color:var(--bt-muted);line-height:1.7}
.bt-task-link:hover{color:var(--bt-fg)}
.bt-task-link.deleted{color:color-mix(in srgb,#b65b4c 75%,var(--bt-fg));border-bottom:0}
.bt-env{display:flex;align-items:center;gap:4px;color:var(--bt-muted);font-size:var(--bt-text-2xs)}
.bt-env .bt-icon{width:12px;height:12px}
.bt-badge{display:inline-flex;align-items:center;gap:4px;border-radius:.375rem;padding:2px 7px;font-size:var(--bt-text-2xs);line-height:1.5;white-space:nowrap;background:var(--bt-soft);color:var(--bt-muted);font-weight:500}
.bt-badge.pending{color:color-mix(in srgb,#a17a3f 65%,var(--bt-fg));background:color-mix(in srgb,#d1ad70 14%,var(--bt-bg))}
.bt-badge.accepted{color:var(--bt-accent);background:color-mix(in srgb,#83ae8d 13%,var(--bt-bg))}
.bt-badge.warning{color:color-mix(in srgb,#af7b3d 65%,var(--bt-fg));background:color-mix(in srgb,#cba16b 17%,var(--bt-bg))}
.bt-detail{flex:1;min-width:0;display:flex;flex-direction:column;overflow:auto}
.bt-detail-inner{padding:18px 22px 12px;flex:1}
.bt-detail-kicker{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--bt-muted);font-size:var(--bt-text-2xs);margin-bottom:18px}
.bt-detail-title{margin:0;font-size:var(--bt-text-2xl);font-weight:650;letter-spacing:-.035em;line-height:1.35;overflow-wrap:anywhere;text-wrap:balance}
.bt-detail-person{display:flex;align-items:center;gap:8px;margin:12px 0 16px}
.bt-detail-person .bt-avatar{width:31px;height:31px}
.bt-detail-person strong{font-size:var(--bt-text-xs);font-weight:600}
.bt-detail-person small{display:block;color:var(--bt-muted);font-size:var(--bt-text-2xs);margin-top:2px}
.bt-section-label{font-size:var(--bt-text-xs);font-weight:650;color:var(--bt-muted);letter-spacing:.04em;margin:16px 0 8px}
.bt-brief{font-size:var(--bt-text-sm);line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--bt-fg);text-wrap:pretty}
.bt-shell .bt-brief-editor{display:block;width:100%;min-height:10rem;resize:vertical;padding:10px 12px;border:1px solid var(--bt-line);border-radius:.5rem;background:var(--bt-bg);color:var(--bt-fg);font-size:var(--bt-text-sm);line-height:1.65;font-weight:400}
.bt-brief-tools{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:7px;font-size:var(--bt-text-2xs);color:var(--bt-muted)}
.bt-original-brief{margin-top:13px;color:var(--bt-muted);font-size:var(--bt-text-xs)}
.bt-original-brief summary{cursor:pointer;margin-bottom:7px}
.bt-original-brief .bt-brief{color:var(--bt-muted);font-size:var(--bt-text-xs)}
.bt-directory{background:var(--bt-soft);border:1px solid var(--bt-line);border-radius:.5rem;padding:10px 12px;margin:16px 0 0}
.bt-directory-head{display:flex;align-items:center;gap:6px;color:var(--bt-muted);font-size:var(--bt-text-2xs);margin-bottom:7px}
.bt-path{font:var(--bt-text-2xs)/1.7 'SFMono-Regular',Consolas,monospace;overflow-wrap:anywhere;display:block}
.bt-hint{font-size:var(--bt-text-2xs);line-height:1.8;color:var(--bt-muted);margin:9px 0 0}
.bt-warning{padding:10px 12px;border:1px solid color-mix(in srgb,#c18e4d 25%,var(--bt-bg));border-radius:.5rem;background:color-mix(in srgb,#d7b376 9%,var(--bt-bg));font-size:var(--bt-text-xs);line-height:1.7;margin-top:14px}
.bt-warning strong{display:block;font-weight:600;margin-bottom:4px}
.bt-detail-footer{padding:12px 22px 16px;border-top:1px solid var(--bt-line);background:var(--bt-bg);position:sticky;bottom:0}
.bt-detail-buttons{display:flex;gap:9px}.bt-detail-buttons>.primary{flex:1}.bt-detail-footer .bt-hint{font-size:var(--bt-text-2xs);text-align:center;margin-top:9px}
.bt-empty{display:flex;flex:1;min-height:160px;align-items:center;justify-content:center;flex-direction:column;text-align:center;padding:24px;color:var(--bt-muted)}
.bt-empty-icon{width:44px;height:44px;border:1px solid var(--bt-line);background:var(--bt-soft);border-radius:16px;display:flex;align-items:center;justify-content:center;margin-bottom:15px}
.bt-empty-icon svg{width:23px;height:23px;color:#7b9b87}
.bt-empty strong{font-size:var(--bt-text-md);color:var(--bt-fg);font-weight:550}.bt-empty p{font-size:var(--bt-text-xs);line-height:1.9;margin:7px 0 0;max-width:230px}
.bt-pending-send{margin:8px;padding:11px;border:1px dashed color-mix(in srgb,#c18e4d 35%,var(--bt-bg));border-radius:8px;font-size:var(--bt-text-2xs);display:grid;gap:7px}
.bt-pending-send strong{font-size:var(--bt-text-xs)}
.bt-dialog-cover{position:absolute;inset:0;z-index:10;background:rgb(17 28 23 / 24%);display:flex;align-items:center;justify-content:center;padding:24px;backdrop-filter:blur(2px)}
.bt-dialog{width:min(440px,100%);max-height:100%;overflow:auto;background:var(--bt-bg);border:1px solid var(--bt-line);border-radius:12px;box-shadow:0 16px 70px rgb(12 30 21 / 20%)}
.bt-dialog-header{display:flex;align-items:flex-start;justify-content:space-between;padding:18px 20px 0;gap:12px}
.bt-dialog-header h2{margin:0;font-size:var(--bt-text-lg);font-weight:650;letter-spacing:-.5px}
.bt-dialog-header p{color:var(--bt-muted);font-size:var(--bt-text-xs);line-height:1.8;margin:6px 0 0}
.bt-dialog-body{padding:16px 20px;display:grid;gap:12px}
.bt-field{display:grid;gap:7px;font-size:var(--bt-text-xs);font-weight:550}
.bt-field input,.bt-field select,.bt-field textarea{background:var(--bt-bg);border:1px solid var(--bt-line);border-radius:.4375rem;min-height:2.125rem;padding:7px 9px;color:var(--bt-fg);width:100%;min-width:0;font-size:var(--bt-text-sm);font-weight:400}
.bt-field textarea{resize:vertical;min-height:8.5rem;line-height:1.8}
.bt-field small{font-size:var(--bt-text-2xs);font-weight:400;color:var(--bt-muted)}
.bt-two-fields{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.bt-env-head,.bt-env-row{display:grid;grid-template-columns:110px 120px minmax(0,1fr) 66px;gap:8px;align-items:center}
.bt-env-head{font-size:var(--bt-text-2xs);color:var(--bt-muted);letter-spacing:.05em;font-weight:600;padding:0 2px 2px}
.bt-env-row{margin-bottom:6px}
.bt-env-row input{background:var(--bt-bg);border:1px solid var(--bt-line);border-radius:.4375rem;min-height:2rem;padding:6px 8px;color:var(--bt-fg);width:100%;min-width:0;font-size:var(--bt-text-sm)}
.bt-env-actions{display:flex;gap:2px;justify-content:flex-end}
.bt-dialog.bt-project-dialog{width:min(760px,100%);height:min(800px,100%);display:flex;flex-direction:column;overflow:hidden}
.bt-project-dialog .bt-dialog-body{overflow:auto;min-height:0;flex:1}
.bt-project-dialog .bt-dialog-header,.bt-project-dialog .bt-dialog-footer{flex:none}
.bt-project-dialog .bt-dialog-footer{flex-wrap:wrap}
.bt-dispatch-list{list-style:none;padding:0;margin:0;display:grid;gap:12px;align-content:start}
.bt-project-dialog:has(.bt-dispatch-list) .bt-dialog-body{align-content:start}
.bt-dispatch-job{border:1px solid var(--bt-line);border-radius:8px;padding:14px;min-width:0;overflow-wrap:anywhere}
.bt-dispatch-head{display:flex;justify-content:space-between;align-items:start;gap:10px;flex-wrap:wrap}
.bt-dispatch-job h3{font-size:var(--bt-text-sm);margin:0}
.bt-dispatch-job p{margin:8px 0;color:var(--bt-muted)}
.bt-dispatch-job .bt-form-error{margin:10px 0}
.bt-confirm-dialog{padding:0;color:var(--bt-fg);max-width:calc(100vw - 28px);max-height:calc(100dvh - 28px)}
.bt-confirm-dialog h1{margin:0;font-size:var(--bt-text-lg)}
.bt-confirm-dialog:modal{overscroll-behavior:contain}
.bt-confirm-dialog::backdrop{background:rgb(17 28 23 / 30%);overflow:hidden;overscroll-behavior:contain}
.bt-project-form{display:grid;gap:18px;min-width:0}
.bt-project-form fieldset{border:1px solid var(--bt-line);border-radius:8px;padding:14px;min-width:0;display:grid;gap:12px;margin:0}
.bt-project-form legend{padding:0 6px;font-size:var(--bt-text-sm);font-weight:600}
.bt-project-fields{display:grid;grid-template-columns:1fr 1fr;gap:12px;min-width:0}
.bt-project-line{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.bt-project-line .bt-field{flex:1;min-width:160px}
.bt-project-check{display:flex;align-items:center;gap:8px;font-size:var(--bt-text-sm);line-height:1.6}
.bt-project-check input{accent-color:var(--bt-accent);width:16px;height:16px;flex:none}
.bt-project-form .bt-hint{margin:0;line-height:1.8;overflow-wrap:anywhere}
.bt-project-form :user-invalid{border-color:var(--bt-danger,#b42318)}
@container(max-width:540px){.bt-project-fields{grid-template-columns:1fr}.bt-project-form fieldset{padding:10px}}
@media(pointer:coarse){.bt-project-form input:not([type=checkbox]),.bt-project-form select,.bt-project-form button{min-height:48px}}
.bt-dialog-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:12px 20px 16px;border-top:1px solid var(--bt-line)}
.bt-form-error{background:color-mix(in srgb,#b65b4c 9%,var(--bt-bg));border-radius:7px;padding:10px 12px;font-size:var(--bt-text-xs);color:var(--bt-fg);line-height:1.8}
.bt-room-member{display:flex;align-items:center;gap:10px;padding:9px 0}
.bt-room-member .bt-icon-button{margin-left:auto}
.bt-room-code{display:flex;align-items:center;justify-content:space-between;padding:13px 15px;background:var(--bt-soft);border-radius:9px}
.bt-room-code code{font-size:var(--bt-text-xl);font-weight:600;letter-spacing:4px}
.bt-mobile-back{display:none}
.bt-spinner{animation:bt-spin .8s linear infinite}
@keyframes bt-fade{from{opacity:0}to{opacity:1}}
@keyframes bt-enter{from{opacity:0;transform:translateY(9px) scale(.992)}to{opacity:1;transform:none}}
@keyframes bt-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.bt-backdrop,.bt-shell,.bt-spinner{animation:none}.bt-shell button{transition:none}}
@media(max-width:1050px){.bt-backdrop{padding:22px}.bt-shell{height:calc(100dvh - 44px)}.bt-sidebar{width:176px}.bt-task-column{width:260px}.bt-detail-inner{padding:20px}.bt-detail-footer{padding:16px 20px}.bt-page-head{padding:20px 20px 0}}
@media(max-width:780px){.bt-backdrop{padding:12px}.bt-shell{height:calc(100dvh - 24px);border-radius:12px}.bt-sidebar{width:150px;padding-left:7px;padding-right:7px}.bt-task-column{width:220px}.bt-page-subtitle{max-width:200px}.bt-detail-title{font-size:var(--bt-text-xl)}.bt-wordmark small{display:none}.bt-page-title{font-size:var(--bt-text-lg)}}
@media(max-width:650px){.bt-topbar{height:58px;min-height:58px;padding:0 16px}.bt-sidebar{display:none}.bt-page-head{padding:17px 16px 0}.bt-page-subtitle{max-width:none;font-size:var(--bt-text-2xs)}.bt-page-title-row{gap:8px}.bt-page-title-row>.bt-button{padding:7px 10px}.bt-task-column{width:100%;border-right:0}.bt-detail{display:none}.bt-inbox.has-selection .bt-task-column{display:none}.bt-inbox.has-selection .bt-detail{display:flex}.bt-mobile-back{display:inline-flex}.bt-detail-inner{padding:16px 22px}.bt-detail-footer{padding:15px 22px}.bt-dialog-cover{padding:14px}.bt-dialog-body{padding:16px 20px}.bt-dialog-header{padding:20px 20px 0}.bt-dialog-footer{padding:15px 20px}.bt-two-fields{grid-template-columns:1fr}.bt-env-head{display:none}.bt-env-row{grid-template-columns:1fr;gap:4px}.bt-env-actions{justify-content:flex-start}.bt-message{margin:10px 16px 0}}
@container(max-width:440px){.bt-sidebar{display:none}.bt-topbar{height:58px;min-height:58px;padding:0 12px;gap:8px}.bt-top-actions{gap:6px}.bt-connection,.bt-divider,.bt-wordmark small{display:none}.bt-wordmark{font-size:1rem}.bt-page-head{padding:17px 14px 0}.bt-page-title-row{gap:8px}.bt-page-title{font-size:1.0625rem;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.bt-page-title-row>.bt-button{padding:7px 10px}.bt-page-subtitle{font-size:var(--bt-text-2xs)}.bt-tabs{gap:16px}.bt-tab{font-size:var(--bt-text-xs);white-space:nowrap}.bt-task-column{width:100%;border-right:0}.bt-detail{display:none}.bt-inbox.has-selection .bt-task-column{display:none}.bt-inbox.has-selection .bt-detail{display:flex}.bt-mobile-back{display:inline-flex}.bt-dialog-cover{padding:10px}.bt-dialog-header{padding:16px 14px 0}.bt-dialog-body{padding:14px}.bt-dialog-footer{padding:12px 14px;gap:6px}.bt-two-fields,.bt-env-row{grid-template-columns:1fr}.bt-env-head{display:none}.bt-env-actions{justify-content:flex-start}}
@container(max-width:340px){.bt-topbar{padding:0 10px;gap:6px}.bt-wordmark{display:none}.bt-brand{gap:0}.bt-top-actions{gap:4px}}
`

    const paths = {
      inbox: ['M4 4h16v16H4z', 'M4 12h4l2 3h4l2-3h4'],
      arrow: ['M5 12h14', 'm13 6 6 6-6 6'],
      back: ['M19 12H5', 'm11 6-6 6 6 6'],
      close: ['m6 6 12 12', 'M18 6 6 18'],
      plus: ['M12 5v14', 'M5 12h14'],
      copy: ['M9 9h11v11H9z', 'M15 5V3H3v12h2'],
      search: ['M20 20l-5-5', 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14'],
      folder: ['M3 6h6l2 2h10v12H3z'],
      branch: ['M6 6v12', 'M6 9c0 4 12 1 12 6v3', 'M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6', 'M6 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4', 'M18 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4'],
      clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', 'M12 7v5l3 2'],
      check: ['m5 12 4 4L19 6'],
      warning: ['m12 3 10 18H2z', 'M12 9v4', 'M12 16h.01'],
      send: ['m22 2-7 20-4-9-9-4z', 'M22 2 11 13'],
      people: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
      refresh: ['M20 7v5h-5', 'M4 17v-5h5', 'M6 7a7 7 0 0 1 11-2l3 3', 'M18 17a7 7 0 0 1-11 2l-3-3'],
      dots: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
      chevron: ['m14 6-6 6 6 6'],
      trash: ['M3 6h18', 'M9 6V3h6v3', 'M5 6l1 15h12l1-15', 'M10 10v7', 'M14 10v7'],
    }
    function Icon({ name, spin = false }) {
      return h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.55, strokeLinecap: 'round', strokeLinejoin: 'round', className: 'bt-icon' + (spin ? ' bt-spinner' : ''), 'aria-hidden': true }, (paths[name] ?? paths.inbox).map((d, index) => h('path', { key: index, d })))
    }

    let opened = false
    const listeners = new Set()
    const setOpen = value => { opened = value; for (const listener of listeners) listener() }
    const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener) }
    const openSnapshot = () => opened

    let attentionCount = 0
    const countListeners = new Set()
    const setAttentionCount = value => {
      const next = Math.max(0, Number(value) || 0)
      if (next === attentionCount) return
      attentionCount = next
      if (typeof document !== 'undefined') {
        if (next > 0) {
          document.documentElement.dataset.batonAttention = ''
          document.documentElement.style.setProperty('--baton-attention', next > 9 ? '9+' : String(next))
        } else {
          delete document.documentElement.dataset.batonAttention
          document.documentElement.style.removeProperty('--baton-attention')
        }
      }
      for (const listener of countListeners) listener()
    }
    const subscribeCount = listener => { countListeners.add(listener); return () => countListeners.delete(listener) }
    const countSnapshot = () => attentionCount

    let openSession = () => { throw new Error('会话导航服务尚未就绪。') }
    let pickDirectory = async () => null

    async function call(body) {
      let response
      try { response = await fetch(API, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) }
      catch {
        const error = new Error('连接中断，操作结果暂未确认。请检查后重试。')
        error.data = { ok: false, code: 'connection-closed', error: error.message }
        throw error
      }
      const data = await response.json().catch(() => ({ ok: false, code: 'internal', error: '服务响应不完整，操作结果暂未确认。' }))
      if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.ok !== 'boolean') {
        const error = new Error('服务响应不完整，操作结果暂未确认。')
        error.data = { ok: false, code: 'internal', error: error.message }
        throw error
      }
      if (!response.ok || data.ok === false) {
        const error = new Error(data.error ?? '操作未完成，请稍后重试。')
        error.data = { ...data, ok: false, code: data.code ?? 'internal' }
        throw error
      }
      return data
    }

    function useFocusTrap(ref, active, close) {
      const closeRef = useRef(close)
      closeRef.current = close
      useEffect(() => {
        if (!active || !ref.current) return undefined
        const previous = document.activeElement
        const node = ref.current
        const focusable = () => Array.from(node.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')).filter(element => element.getClientRects().length)
        const first = focusable()[0]
        first?.focus()
        const onKey = event => {
          if (event.key !== 'Tab') return
          const items = focusable()
          if (!items.length) { event.preventDefault(); return }
          const index = items.indexOf(document.activeElement)
          if (event.shiftKey && index <= 0) { event.preventDefault(); items.at(-1).focus() }
          else if (!event.shiftKey && (index < 0 || index === items.length - 1)) { event.preventDefault(); items[0].focus() }
        }
        node.addEventListener('keydown', onKey)
        return () => { node.removeEventListener('keydown', onKey); if (previous?.isConnected) previous.focus() }
      }, [ref, active])
      // React bubbling lets a nested menu consume Escape before its dialog does.
      return event => {
        if (active && event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          event.stopPropagation()
          closeRef.current()
        }
      }
    }

    function Button({ children, icon, tone = '', busy, ...props }) {
      return h('button', { type: 'button', ...props, className: 'bt-button ' + tone }, [busy ? h(Icon, { key: 'i', name: 'refresh', spin: true }) : icon ? h(Icon, { key: 'i', name: icon }) : null, children])
    }
    function IconButton({ label, icon, ...props }) {
      return h('button', { type: 'button', title: label, 'aria-label': label, ...props, className: 'bt-icon-button' }, h(Icon, { name: icon }))
    }

    function CopyButton({ value, label, icon = 'copy', children, tone = '', ...props }) {
      const [done, setDone] = useState(false)
      const timer = useRef(null)
      useEffect(() => () => clearTimeout(timer.current), [])
      async function onCopy(event) {
        event.stopPropagation()
        try {
          await navigator.clipboard.writeText(value)
          setDone(true)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setDone(false), 1600)
        } catch {
          setDone(false)
        }
      }
      if (children) {
        return h('button', { type: 'button', ...props, title: done ? '已复制' : label, 'aria-label': done ? '已复制' : label, className: 'bt-button ' + tone + (done ? ' copied' : ''), onClick: onCopy }, [h(Icon, { key: 'i', name: done ? 'check' : icon }), done ? '已复制' : children])
      }
      return h('button', { type: 'button', title: done ? '已复制' : label, 'aria-label': done ? '已复制' : label, ...props, className: 'bt-icon-button' + (done ? ' copied' : ''), onClick: onCopy }, h(Icon, { name: done ? 'check' : icon }))
    }
    function Avatar({ name }) { return h('span', { className: 'bt-avatar', 'aria-hidden': true }, Array.from(name ?? '?').slice(0, 1).join('')) }
    function Field({ label, hint, children }) { return h('label', { className: 'bt-field' }, [h('span', { key: 'l' }, label), React.isValidElement(children) ? React.cloneElement(children, { key: 'control' }) : children, hint ? h('small', { key: 'h' }, hint) : null]) }
    function Empty({ title, description, icon = 'inbox' }) {
      return h('div', { className: 'bt-empty' }, [h('div', { key: 'i', className: 'bt-empty-icon' }, h(Icon, { name: icon })), h('strong', { key: 't' }, title), h('p', { key: 'd' }, description)])
    }
    function relative(time) {
      const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000))
      if (minutes < 1) return '刚刚'
      if (minutes < 60) return minutes + ' 分钟前'
      if (minutes < 1440) return Math.floor(minutes / 60) + ' 小时前'
      return Math.floor(minutes / 1440) + ' 天前'
    }
    function statusFor(task, record, incoming) {
      if (incoming && record?.phase === 'needs-review') return { text: '需核对', tone: 'warning' }
      if (incoming && task.status === 'accepted' && record?.phase === 'unsubmitted') return { text: '待启动', tone: 'warning' }
      if (incoming && record?.phase === 'submitted') return { text: '已提交', tone: 'accepted' }
      if (incoming && record?.phase === 'handled') return { text: '已自行处理', tone: '' }
      return task.status === 'pending' ? { text: incoming ? '待你确认' : '等待接手', tone: 'pending' } : task.status === 'accepted' ? { text: '已接手', tone: 'accepted' } : { text: '已拒绝', tone: '' }
    }
    function Badge({ value }) { return h('span', { className: 'bt-badge ' + value.tone }, value.text) }
    function newDraft(room = '') { return { taskId: crypto.randomUUID(), room, to: '', env: '', title: '', brief: '' } }
    function visibilityFor(task, userId) {
      return task.from.userId === userId ? task.fromVisibility ?? 'active' : task.toVisibility ?? 'active'
    }

    function Dialog({ title, description, children, footer, close, wide = false }) {
      const ref = useRef(null)
      const onKeyDown = useFocusTrap(ref, true, close)
      return h('div', { className: 'bt-dialog-cover', onMouseDown: event => { if (event.target === event.currentTarget) close() } }, h('section', { ref, onKeyDown, className: 'bt-dialog' + (wide ? ' bt-project-dialog' : ''), role: 'dialog', 'aria-modal': true, 'aria-label': title }, [
        h('header', { key: 'h', className: 'bt-dialog-header' }, [h('div', { key: 't' }, [h('h2', { key: 'title' }, title), description ? h('p', { key: 'd' }, description) : null]), h(IconButton, { key: 'x', label: '关闭对话框', icon: 'close', onClick: close })]),
        h('div', { key: 'b', className: 'bt-dialog-body' }, children),
        h('footer', { key: 'f', className: 'bt-dialog-footer' }, footer),
      ]))
    }

    function SidebarBatonIcon({ size = 18, active = false }) {
      const attention = useSyncExternalStore(subscribeCount, countSnapshot)
      useEffect(() => {
        if (active) return undefined
        let mounted = true
        let timer
        async function poll() {
          try {
            const result = await call({ action: 'counts' })
            if (mounted) setAttentionCount(result.attention)
          } catch {}
          if (mounted) timer = setTimeout(poll, 15000)
        }
        poll()
        return () => { mounted = false; clearTimeout(timer) }
      }, [active])
      return h('span', {
        className: 'bt-nav-icon', style: { width: size, height: size },
        title: attention > 0 ? attention + ' 条待处理' : '接力',
        'aria-hidden': true,
      }, h(Icon, { name: 'inbox' }))
    }

    function ConfirmationDialog({ title, description, children, footer, close }) {
      const ref = useRef(null)
      const titleId = useId()
      useEffect(() => { ref.current.showModal() }, [])
      return h('dialog', { ref, className: 'bt-dialog bt-confirm-dialog', 'aria-labelledby': titleId, onClose: close }, [
        h('header', { key: 'header', className: 'bt-dialog-header' }, [h('div', { key: 'text' }, [h('h1', { key: 'title', id: titleId }, title), h('p', { key: 'description' }, description)]), h(IconButton, { key: 'close', label: '关闭对话框', icon: 'close', onClick: () => ref.current.close() })]),
        h('div', { key: 'body', className: 'bt-dialog-body' }, children),
        h('footer', { key: 'footer', className: 'bt-dialog-footer' }, footer),
      ])
    }

    class PanelBoundary extends React.Component {
      constructor(props) { super(props); this.state = { error: null } }
      static getDerivedStateFromError(error) { return { error } }
      componentDidCatch(error) { console.error('baton panel crashed', error) }
      render() {
        if (this.state.error) return h('div', { style: { padding: 24, color: '#b42318', fontSize: '0.8125rem' } }, 'Baton 面板加载失败：' + (this.state.error?.message ?? '未知错误'))
        return this.props.children
      }
    }

    function MainPanel() { return h(PanelBoundary, null, h(Panel, { embedded: true })) }

    function EnvPicker({ value, options, disabled, onChange }) {
      const [open, setOpen] = useState(false)
      const [active, setActive] = useState(-1)
      const ref = useRef(null)
      const selected = options.some(option => option.key === value)
      const query = value && !selected ? value.toLowerCase() : ''
      const filtered = options.filter(option => !query || option.key.toLowerCase().includes(query) || String(option.label ?? '').toLowerCase().includes(query))
      useEffect(() => {
        if (!open) return undefined
        const close = event => { if (!ref.current?.contains(event.target)) setOpen(false) }
        document.addEventListener('mousedown', close)
        return () => document.removeEventListener('mousedown', close)
      }, [open])
      const choose = key => { onChange(key); setOpen(false); setActive(-1) }
      return h('div', { ref, className: 'bt-combo', onKeyDown: event => {
        if (event.key === 'Escape' && open) {
          event.preventDefault()
          event.stopPropagation()
          ref.current?.querySelector('input')?.focus()
          setOpen(false)
          setActive(-1)
        }
      } }, [
        h('input', {
          key: 'input', role: 'combobox', 'aria-expanded': open, 'aria-controls': 'bt-env-options',
          value, maxLength: 64, disabled, placeholder: 'frontend',
          onFocus: () => { if (!disabled && !value) setOpen(true) },
          onClick: () => { if (!disabled) setOpen(true) },
          onChange: event => { onChange(event.target.value); setOpen(true); setActive(-1) },
          onKeyDown: event => {
            if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive(index => Math.min(filtered.length - 1, index + 1)) }
            else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(-1, index - 1)) }
            else if (event.key === 'Enter' && open && active >= 0 && filtered[active]) { event.preventDefault(); choose(filtered[active].key) }
          },
        }),
        open && filtered.length ? h('div', { key: 'menu', className: 'bt-combo-menu', id: 'bt-env-options', role: 'listbox' }, filtered.map((option, index) => h('button', {
          key: option.key, type: 'button', role: 'option', 'aria-selected': option.key === value,
          className: 'bt-combo-option' + (index === active ? ' active' : ''),
          onMouseDown: event => event.preventDefault(),
          onClick: () => choose(option.key),
        }, [
          h('span', { key: 'k', className: 'bt-combo-key' }, option.key),
          option.label && option.label !== option.key ? h('span', { key: 'l', className: 'bt-combo-label' }, option.label) : null,
        ]))) : null,
      ])
    }

    function EnvironmentDialog({ initial, close, onSaved }) {
      const [rows, setRows] = useState(() => (initial ?? []).map(({ key, label, cwd }) => ({ key, label: label ?? key, cwd })))
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      useEffect(() => {
        let active = true
        call({ action: 'environments.list' })
          .then(result => { if (active && Array.isArray(result.environments)) setRows(result.environments.map(({ key, label, cwd }) => ({ key, label: label ?? key, cwd }))) })
          .catch(() => {})
        return () => { active = false }
      }, [])
      const change = (index, field, value) => setRows(current => current.map((row, position) => position === index ? { ...row, [field]: value } : row))
      const browse = async (index) => {
        try { const path = await pickDirectory(); if (path) change(index, 'cwd', path) } catch (failure) { setError(failure.message) }
      }
      const save = async () => {
        const clean = rows.map(row => ({ key: row.key.trim(), label: row.label.trim() || row.key.trim(), cwd: row.cwd.trim() })).filter(row => row.key || row.label || row.cwd)
        const keys = new Set()
        for (const row of clean) {
          if (!/^[A-Za-z0-9_-]{1,64}$/.test(row.key)) { setError('key 只能包含字母、数字、下划线和连字符，长度 1–64。'); return }
          if (keys.has(row.key)) { setError('存在重复的环境 key。'); return }
          keys.add(row.key)
          if (!row.cwd) { setError('每个环境都需要一个本机绝对目录。'); return }
        }
        setBusy(true)
        setError('')
        try {
          const result = await call({ action: 'environments.save', environments: clean })
          onSaved(result.environments ?? clean, result.published === false ? '已保存在本机，连接恢复后会同步给队友。' : undefined)
        } catch (failure) {
          if (failure.data?.saved) onSaved(failure.data.environments ?? clean, '本机配置已保存，但尚未同步给队友。请稍后重新保存或重连。')
          else setError(failure.message)
        } finally {
          setBusy(false)
        }
      }
      const cancel = h(Button, { key: 'cancel', disabled: busy, onClick: close }, '取消')
      return h(Dialog, {
        title: '本机执行环境', close: () => { if (!busy) close() },
        description: '这些环境只在本机生效。队友只会看到 key 和名称，不会看到你的目录。',
        footer: [cancel, h(Button, { key: 'save', tone: 'primary', busy, disabled: busy, onClick: save }, '保存')],
      }, [
        h('div', { key: 'head', className: 'bt-env-head' }, [h('span', { key: 'k' }, 'KEY'), h('span', { key: 'l' }, '名称'), h('span', { key: 'c' }, '本机绝对目录'), h('span', { key: 'a' })]),
        ...rows.map((row, index) => h('div', { key: index, className: 'bt-env-row' }, [
          h('input', { key: 'k', 'aria-label': '环境 key ' + (index + 1), value: row.key, maxLength: 64, disabled: busy, placeholder: 'frontend', onChange: event => change(index, 'key', event.target.value) }),
          h('input', { key: 'l', 'aria-label': '环境名称 ' + (index + 1), value: row.label, maxLength: 40, disabled: busy, placeholder: '前端', onChange: event => change(index, 'label', event.target.value) }),
          h('input', { key: 'c', 'aria-label': '本机目录 ' + (index + 1), value: row.cwd, disabled: busy, placeholder: '/absolute/path', onChange: event => change(index, 'cwd', event.target.value) }),
          h('div', { key: 'a', className: 'bt-env-actions' }, [
            h(IconButton, { key: 'pick', label: '选择目录', icon: 'folder', disabled: busy, onClick: () => browse(index) }),
            h(IconButton, { key: 'del', label: '删除环境', icon: 'close', disabled: busy, onClick: () => setRows(current => current.filter((_, position) => position !== index)) }),
          ]),
        ])),
        rows.length === 0 ? h('p', { key: 'empty', className: 'bt-hint' }, '还没有环境。添加一个 key 和本机目录，队友才能把任务交到对应目录。') : null,
        h(Button, { key: 'add', icon: 'plus', disabled: busy || rows.length >= 20, onClick: () => setRows(current => [...current, { key: '', label: '', cwd: '' }]) }, '添加环境'),
        error ? h('div', { key: 'error', className: 'bt-form-error', role: 'alert' }, error) : null,
      ])
    }

    function ProjectField({ label, hint, children }) {
      const id = useId()
      return h('div', { className: 'bt-field' }, [
        h('label', { key: 'label', htmlFor: id }, label),
        React.cloneElement(children, { key: 'control', id, name: id, ...(hint ? { 'aria-describedby': id + '-hint' } : {}) }),
        hint ? h('small', { key: 'hint', id: id + '-hint' }, hint) : null,
      ])
    }

    function RepositoryFields({ repository, index, environments, busy, change, remove }) {
      const [inspection, setInspection] = useState(null)
      const [reading, setReading] = useState(false)
      const [error, setError] = useState('')
      const mounted = useRef(true)
      useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
      const updatePath = path => {
        setInspection(null)
        setError('')
        change({ ...repository, path, remote: '', baseRef: '', targetRef: '' })
      }
      const inspect = async () => {
        setReading(true)
        setError('')
        try {
          const result = await call({ action: 'projects.inspect', path: repository.path.trim() })
          if (!mounted.current) return
          setInspection(result)
          change({ ...repository, path: result.path, remote: result.remotes.includes(repository.remote) ? repository.remote : result.remotes.includes('origin') ? 'origin' : result.remotes.length === 1 ? result.remotes[0] : '' })
        } catch (failure) { if (mounted.current) { setInspection(null); setError(failure.message) } }
        finally { if (mounted.current) setReading(false) }
      }
      const refs = inspection?.path === repository.path ? inspection.refs : []
      const baselines = refs.filter(ref => ref.startsWith('refs/heads/') || ref.startsWith('refs/tags/') || ref.startsWith('refs/remotes/' + repository.remote + '/'))
      const targets = [...new Set(refs.filter(ref => ref.startsWith('refs/heads/')).concat(refs.filter(ref => ref.startsWith('refs/remotes/' + repository.remote + '/')).map(ref => 'refs/heads/' + ref.slice(('refs/remotes/' + repository.remote + '/').length))))]
      const select = (field, options, placeholder) => h('select', { value: repository[field], required: true, onChange: event => change({ ...repository, ...(field === 'remote' ? { baseRef: '', targetRef: '' } : {}), [field]: event.target.value }) }, [
        h('option', { key: 'empty', value: '' }, placeholder),
        ...(repository[field] && !options.includes(repository[field]) ? [h('option', { key: 'current', value: repository[field] }, repository[field] + '（当前配置）')] : []),
        ...options.map(value => h('option', { key: value, value }, value.replace(/^refs\/(heads|remotes|tags)\//, ''))),
      ])
      return h('fieldset', { disabled: busy || reading }, [
        h('legend', { key: 'legend' }, '仓库 ' + (index + 1)),
        h('div', { key: 'key', className: 'bt-project-fields' }, [
          h(ProjectField, { key: 'key', label: '仓库标识', hint: '字母、数字、下划线或连字符。' }, h('input', { value: repository.key, required: true, pattern: '[A-Za-z0-9_-]{1,64}', maxLength: 64, autoCapitalize: 'none', spellCheck: false, onChange: event => change({ ...repository, key: event.target.value }) })),
          h(ProjectField, { key: 'environment', label: '从已有工作目录选择' }, h('select', { value: environments.find(entry => entry.cwd === repository.path)?.key ?? '', onChange: event => { const environment = environments.find(entry => entry.key === event.target.value); if (environment) updatePath(environment.cwd) } }, [h('option', { key: 'custom', value: '' }, '选择已有目录，或在下方填写'), ...environments.map(entry => h('option', { key: entry.key, value: entry.key }, entry.label ?? entry.key))])),
        ]),
        h(ProjectField, { key: 'path', label: '本机 Git 仓库目录' }, h('input', { value: repository.path, required: true, spellCheck: false, autoCapitalize: 'none', onChange: event => updatePath(event.target.value) })),
        h('div', { key: 'actions', className: 'bt-project-line' }, [
          h(Button, { key: 'browse', icon: 'folder', onClick: async () => { try { const path = await pickDirectory(); if (path) updatePath(path) } catch (failure) { setError(failure.message) } } }, '选择仓库目录'),
          h(Button, { key: 'inspect', icon: 'refresh', busy: reading, onClick: inspect }, '读取分支'),
          h(Button, { key: 'remove', onClick: remove }, '移除仓库'),
        ]),
        h(ProjectField, { key: 'remote', label: '远端', hint: '读取本机已有引用，不会执行 fetch 或切换分支。' }, select('remote', inspection?.remotes ?? [], '请先读取分支')),
        h('div', { key: 'branches', className: 'bt-project-fields' }, [
          h(ProjectField, { key: 'base', label: '开发基准分支', hint: '每个新任务从该分支固定提交并创建独立工作区。' }, select('baseRef', baselines, '请选择基准分支')),
          h(ProjectField, { key: 'target', label: '交付目标分支', hint: '用于审查交付，不会自动推送或合并。' }, select('targetRef', targets, '请选择交付目标')),
        ]),
        h('label', { key: 'writable', className: 'bt-project-check' }, [h('input', { key: 'input', name: 'writable-' + repository._id, type: 'checkbox', checked: repository.writable, onChange: event => change({ ...repository, writable: event.target.checked }) }), '允许 Agent 修改此任务工作区中的仓库']),
        error ? h('div', { key: 'error', role: 'alert', className: 'bt-form-error' }, error) : null,
      ])
    }

    function ProjectDialog({ environments, close, onSaved }) {
      const formId = useId()
      const [configuration, setConfiguration] = useState({ version: 1, workspaceRoot: '', maxConcurrentJobs: 1, projects: [] })
      const [enabled, setEnabled] = useState(false)
      const [credentialReady, setCredentialReady] = useState(false)
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const errorRef = useRef(null)
      useEffect(() => { if (error) errorRef.current?.focus() }, [error])
      useEffect(() => {
        let active = true
        call({ action: 'projects.list' }).then(result => {
          if (!active) return
          setConfiguration({ ...result.configuration, projects: result.configuration.projects.map(project => ({ ...project, _id: crypto.randomUUID(), repositories: project.repositories.map(repository => ({ ...repository, _id: crypto.randomUUID() })) })) })
          setEnabled(result.enabled === true)
          setCredentialReady(result.credentialReady)
        }).catch(failure => { if (active) setError(failure.message) }).finally(() => { if (active) setLoading(false) })
        return () => { active = false }
      }, [])
      const changeProject = (id, update) => setConfiguration(current => ({ ...current, projects: current.projects.map(project => project._id === id ? update(project) : project) }))
      const newRepository = () => ({ _id: crypto.randomUUID(), key: '', path: '', remote: '', baseRef: '', targetRef: '', writable: true })
      const save = async event => {
        event.preventDefault()
        if (busy || loading) return
        setBusy(true)
        setError('')
        try {
          const clean = { version: 1, workspaceRoot: configuration.workspaceRoot.trim(), maxConcurrentJobs: Number(configuration.maxConcurrentJobs ?? 1), projects: configuration.projects.map(project => ({ key: project.key.trim(), repositories: project.repositories.map(({ key, path, remote, baseRef, targetRef, writable }) => ({ key: key.trim(), path: path.trim(), remote, baseRef, targetRef, writable })), materials: { reader: 'meegle', ...(project.materials.profile?.trim() ? { profile: project.materials.profile.trim() } : {}), linkedTools: project.materials.linkedTools.map(tool => tool.trim()).filter(Boolean) }, ...(project.preview ? { preview: { url: project.preview.url.trim(), services: project.preview.services.map(service => {
            let command
            try { command = JSON.parse(service.commandText ?? JSON.stringify(service.command)) } catch { throw new Error('预览启动命令必须是 JSON 参数数组，例如 ["npm","run","dev"]。') }
            return { repository: service.repository, port: Number(service.port), command }
          }) } } : {}) })) }
          const result = await call({ action: 'projects.save', configuration: clean, enabled })
          onSaved(result)
        } catch (failure) { setError(failure.message) }
        finally { setBusy(false) }
      }
      const disable = async () => {
        setBusy(true)
        setError('')
        try { onSaved(await call({ action: 'projects.disable' })) }
        catch (failure) { setError(failure.message) }
        finally { setBusy(false) }
      }
      return h(Dialog, {
        title: '自动接单配置', wide: true, close: () => { if (!busy) close() },
        description: '项目默认值只需配置一次。保存后重载 Baton 生效，已有任务继续使用原会话与固定基线。',
        footer: [h(Button, { key: 'disable', disabled: busy || loading, onClick: disable }, '仅关闭接单'), h(Button, { key: 'cancel', disabled: busy, onClick: close }, '取消'), h(Button, { key: 'save', tone: 'primary', type: 'submit', form: formId, disabled: busy || loading, busy }, '保存配置')],
      }, h('form', { id: formId, method: 'post', action: API, onSubmit: save, className: 'bt-project-form', 'aria-label': '自动接单项目配置' }, [
        loading ? h('p', { key: 'loading', role: 'status', className: 'bt-hint' }, '正在读取本机项目配置…') : null,
        h('fieldset', { key: 'general', disabled: busy || loading }, [
          h('legend', { key: 'legend' }, '本机接单设置'),
          h('p', { key: 'registration', className: 'bt-hint', role: 'status' }, credentialReady ? '设备执行凭据已就绪，密钥不会显示或发送到配置界面。' : '设备执行凭据尚未就绪，请由管理员注册当前设备。'),
          h('label', { key: 'enabled', className: 'bt-project-check' }, [h('input', { key: 'checkbox', type: 'checkbox', name: 'dispatchEnabled', checked: enabled, disabled: !credentialReady, onChange: event => setEnabled(event.target.checked) }), '插件重载后自动接单']),
          h(ProjectField, { key: 'concurrency', label: '同时执行任务数', hint: '每台设备 1–4 个任务；开发可以并行，固定端口预览每次只服务一个任务。' }, h('input', { name: 'maxConcurrentJobs', type: 'number', min: 1, max: 4, step: 1, required: true, value: configuration.maxConcurrentJobs ?? 1, onChange: event => setConfiguration(current => ({ ...current, maxConcurrentJobs: event.target.value })) })),
          h(ProjectField, { key: 'root', label: '任务工作区根目录', hint: '必须位于原仓库之外，任务分支与 worktree 会保留在这里供审查。' }, h('input', { required: true, value: configuration.workspaceRoot, autoCapitalize: 'none', spellCheck: false, onChange: event => setConfiguration(current => ({ ...current, workspaceRoot: event.target.value })) })),
          h(Button, { key: 'browse', icon: 'folder', onClick: async () => { try { const path = await pickDirectory(); if (path) setConfiguration(current => ({ ...current, workspaceRoot: path })) } catch (failure) { setError(failure.message) } } }, '选择任务工作区'),
        ]),
        ...configuration.projects.map((project, index) => h('fieldset', { key: project._id, disabled: busy || loading }, [
          h('legend', { key: 'legend' }, '项目 ' + (index + 1)),
          h(ProjectField, { key: 'key', label: '项目标识', hint: '与服务端授权的项目 key 一致。群和发起人授权由管理员管理。' }, h('input', { required: true, pattern: '[A-Za-z0-9_-]{1,64}', maxLength: 64, autoCapitalize: 'none', spellCheck: false, value: project.key, onChange: event => changeProject(project._id, current => ({ ...current, key: event.target.value })) })),
          ...project.repositories.map((repository, position) => h(RepositoryFields, { key: repository._id, repository, index: position, environments, busy, change: next => changeProject(project._id, current => ({ ...current, repositories: current.repositories.map(entry => entry._id === repository._id ? next : entry) })), remove: () => changeProject(project._id, current => ({ ...current, repositories: current.repositories.filter(entry => entry._id !== repository._id) })) })),
          h(Button, { key: 'add', icon: 'plus', disabled: project.repositories.length >= 20, onClick: () => changeProject(project._id, current => ({ ...current, repositories: [...current.repositories, newRepository()] })) }, '添加仓库'),
          h('details', { key: 'preview' }, [h('summary', { key: 'summary', className: 'bt-hint' }, '本机预览设置'),
            h('p', { key: 'hint', className: 'bt-hint' }, '使用 Auth 已允许的 localhost 地址及固定端口。预览从允许写入的任务 worktree 启动；依赖和环境配置需要在本机准备好，插件不会复制密钥或自动安装依赖。'),
            h('label', { key: 'enabled', className: 'bt-project-check' }, [h('input', { key: 'input', type: 'checkbox', name: 'preview-enabled-' + project._id, checked: !!project.preview, onChange: event => changeProject(project._id, current => ({ ...current, preview: event.target.checked ? { url: 'http://localhost:5173/', services: [{ repository: current.repositories[0]?.key ?? '', port: 5173, command: ['npm', 'run', 'dev', '--', '--port', '5173', '--strictPort'] }] } : undefined })) }), '启用固定端口预览']),
            project.preview ? h('div', { key: 'fields', className: 'bt-project-form' }, [
              h(ProjectField, { key: 'url', label: '本机预览地址', hint: '保留认证白名单中的主机名、路径和端口，不自动换端口。' }, h('input', { type: 'url', name: 'preview-url-' + project._id, required: true, value: project.preview.url, spellCheck: false, autoCapitalize: 'none', onChange: event => changeProject(project._id, current => ({ ...current, preview: { ...current.preview, url: event.target.value } })) })),
              ...project.preview.services.map((service, position) => {
                const update = patch => changeProject(project._id, current => ({ ...current, preview: { ...current.preview, services: current.preview.services.map((entry, index) => index === position ? { ...entry, ...patch } : entry) } }))
                return h('fieldset', { key: position }, [
                  h('legend', { key: 'legend' }, '预览服务 ' + (position + 1)),
                  h(ProjectField, { key: 'repository', label: '服务仓库 ' + (position + 1) }, h('select', { name: `preview-repository-${project._id}-${position}`, required: true, value: service.repository, onChange: event => update({ repository: event.target.value }) }, [h('option', { key: 'empty', value: '' }, '选择仓库'), ...project.repositories.map(repository => h('option', { key: repository._id, value: repository.key }, repository.key || '请先填写仓库标识'))])),
                  h(ProjectField, { key: 'port', label: '固定端口 ' + (position + 1) }, h('input', { name: `preview-port-${project._id}-${position}`, type: 'number', required: true, min: 1024, max: 65535, step: 1, value: service.port, onChange: event => update({ port: event.target.value }) })),
                  h(ProjectField, { key: 'command', label: '启动命令参数 ' + (position + 1), hint: 'JSON 字符串数组，无 shell；命令需明确使用固定端口并在占用时失败。不要填写密钥。' }, h('textarea', { name: `preview-command-${project._id}-${position}`, required: true, rows: 3, spellCheck: false, autoCapitalize: 'none', value: service.commandText ?? JSON.stringify(service.command), onChange: event => update({ commandText: event.target.value }) })),
                  h(Button, { key: 'remove', disabled: project.preview.services.length === 1, onClick: () => changeProject(project._id, current => ({ ...current, preview: { ...current.preview, services: current.preview.services.filter((entry, index) => index !== position) } })) }, '移除预览服务'),
                ])
              }),
              h(Button, { key: 'add', disabled: project.preview.services.length >= 8, onClick: () => changeProject(project._id, current => ({ ...current, preview: { ...current.preview, services: [...current.preview.services, { repository: current.repositories[0]?.key ?? '', port: 3000, command: ['npm', 'run', 'dev'] }] } })) }, '添加配套服务'),
            ]) : null,
          ]),
          h('details', { key: 'materials' }, [h('summary', { key: 'summary', className: 'bt-hint' }, '材料读取设置'),
            h('div', { key: 'fields', className: 'bt-project-fields' }, [
              h(ProjectField, { key: 'profile', label: 'Meegle profile（可选）' }, h('input', { value: project.materials.profile ?? '', autoCapitalize: 'none', spellCheck: false, onChange: event => changeProject(project._id, current => ({ ...current, materials: { ...current.materials, profile: event.target.value } })) })),
              h(ProjectField, { key: 'tools', label: 'PRD / 设计稿读取工具（可选）', hint: '填写 Agent 可用的工具名，用英文逗号分隔。' }, h('input', { value: project.materials.linkedTools.join(','), autoCapitalize: 'none', spellCheck: false, onChange: event => changeProject(project._id, current => ({ ...current, materials: { ...current.materials, linkedTools: event.target.value.split(',') } })) })),
            ]),
          ]),
          h(Button, { key: 'remove', onClick: () => setConfiguration(current => ({ ...current, projects: current.projects.filter(entry => entry._id !== project._id) })) }, '移除项目'),
        ])),
        configuration.projects.length === 0 && !loading ? h('p', { key: 'empty', className: 'bt-hint' }, '还没有项目。添加项目后，选择仓库并明确开发基准与交付目标。') : null,
        h(Button, { key: 'add', icon: 'plus', disabled: busy || loading || configuration.projects.length >= 20, onClick: () => setConfiguration(current => ({ ...current, projects: [...current.projects, { _id: crypto.randomUUID(), key: '', repositories: [newRepository()], materials: { reader: 'meegle', linkedTools: [] } }] })) }, '添加项目'),
        error ? h('div', { key: 'error', ref: errorRef, tabIndex: -1, role: 'alert', className: 'bt-form-error' }, error) : null,
      ]))
    }

    function DispatchDialog({ close, locateSession }) {
      const [snapshot, setSnapshot] = useState(null)
      const [error, setError] = useState('')
      const [navigationError, setNavigationError] = useState('')
      const [loading, setLoading] = useState(true)
      const [opening, setOpening] = useState('')
      const [removal, setRemoval] = useState(null)
      const [confirmed, setConfirmed] = useState(false)
      const [removing, setRemoving] = useState(false)
      const [removalError, setRemovalError] = useState('')
      const [completion, setCompletion] = useState('')
      const [previewBusy, setPreviewBusy] = useState(false)
      const [previewSwitch, setPreviewSwitch] = useState(null)
      const previewFocus = useRef(null)
      const mounted = useRef(false)
      const reading = useRef(false)
      const load = useCallback(async () => {
        if (reading.current) return
        reading.current = true
        try {
          const result = await call({ action: 'dispatch.jobs' })
          if (mounted.current) { setSnapshot(result); setError('') }
        } catch {
          if (mounted.current) setError('自动任务记录无法读取，请检查本机 jobs.json 的格式与权限。下方保留上次读取的记录。')
        } finally { reading.current = false; if (mounted.current) setLoading(false) }
      }, [])
      useEffect(() => {
        mounted.current = true
        let timer
        async function poll() { await load(); if (mounted.current) timer = setTimeout(poll, 2000) }
        poll()
        return () => { mounted.current = false; clearTimeout(timer) }
      }, [load])
      const labels = { claimed: '已接单', running: '执行中', awaiting_input: '等待补充', delivered: '已交付', failed: '失败', needs_review: '需要检查' }
      const phases = { preparing: '准备工作区', creating: '创建会话', prompt_intent: '提交请求' }
      const jobs = snapshot?.jobs ?? []
      const preview = snapshot?.preview ?? { state: 'idle' }
      const previewErrors = {
        preview_unconfigured: '请先在自动接单配置中设置本机预览地址、固定端口和启动命令。',
        preview_readonly: '此任务保留的仓库为只读，当前配置不会改变旧任务权限，请检查任务工作区。',
        preview_port_busy: '固定端口被其他程序占用，请手动停止该服务；插件不会结束外部进程。',
        preview_agent_busy: 'Agent 正在使用固定端口验证，请等它释放预览。',
        preview_busy: '已有预览占用固定端口，请刷新后确认切换。',
        preview_changed: '当前预览已变化，请刷新后重新选择。',
        preview_session_busy: '该任务仍在执行或等待批准，请在任务停止后验收。',
        preview_session_unknown: '无法确认任务会话已停止，请在 DSH 检查后重试。',
        preview_timeout: '服务未按时就绪，请检查 worktree 的环境、固定端口及启动命令。',
      }
      const previewOperation = async (action, job, replaceJobId) => {
        previewFocus.current?.focus()
        setPreviewBusy(true)
        setNavigationError('')
        try {
          await call({ action, jobId: job.id, ...(replaceJobId ? { replaceJobId } : {}) })
          if (mounted.current) { setPreviewSwitch(null); await load() }
        } catch (error) {
          if (mounted.current) { setPreviewSwitch(null); setNavigationError(previewErrors[error.data?.code] ?? '本机预览操作未完成，请检查工作区、依赖和启动命令。'); await load() }
        } finally { if (mounted.current) setPreviewBusy(false) }
      }
      if (previewSwitch) return h(ConfirmationDialog, {
        title: '切换本机预览', description: '固定端口每次只预览一个任务。切换会停止当前预览服务，其他任务的代码和会话会保留。', close: () => { if (!previewBusy) setPreviewSwitch(null) },
        footer: [h(Button, { key: 'cancel', autoFocus: true, disabled: previewBusy, onClick: () => setPreviewSwitch(null) }, '取消'), h(Button, { key: 'confirm', busy: previewBusy, disabled: previewBusy, onClick: () => previewOperation('dispatch.preview.start', previewSwitch.job, previewSwitch.previousId) }, '确认切换')],
      }, h('p', null, `从 ${previewSwitch.previousId} 切换到 ${previewSwitch.job.id}。继续使用项目配置中的固定地址和端口。`))
      const cancelRemoval = () => { setRemoval(null); setConfirmed(false); setRemovalError('') }
      if (removal) return h(ConfirmationDialog, {
        key: 'confirm', title: '结束并移除旧任务', description: '工作区和会话会保留，不会删除文件或重新运行任务。服务端确认结束后，才释放占用并移除列表记录。', close: cancelRemoval,
        footer: [h(Button, { key: 'cancel', autoFocus: true, disabled: removing, onClick: cancelRemoval }, '取消'), h(Button, { key: 'confirm', tone: 'danger', busy: removing, disabled: !confirmed || removing, onClick: async () => {
          setRemoving(true)
          setRemovalError('')
          try {
            await call({ action: 'dispatch.dismiss', jobId: removal.id, confirmed: true })
            if (mounted.current) { cancelRemoval(); setCompletion('旧任务已结束并移除。可在飞书重新发送工作项链接并 @ 机器人，以新任务重新开始。'); await load() }
          } catch (error) {
            const messages = {
              session_busy: '会话仍在运行、排队或等待批准，请先在 DSH 中停止该任务。',
              session_unavailable: '无法确认会话已停止，任务记录保留，请检查 DSH 会话后重试。',
              dispatch_busy: '插件正在处理任务状态，请稍后再试。',
              dispatch_offline: '结束任务需要连接服务端，请连接后重试。',
              dispatch_unavailable: '请先启用自动接单并重载插件，连接服务端后再结束任务。',
              invalid_job: '当前任务状态已变化，请取消并刷新列表后检查。',
            }
            if (mounted.current) setRemovalError(Object.hasOwn(messages, error.data?.code) ? messages[error.data.code] : '结束结果尚未确认，任务记录保留。请检查连接与服务端版本，稍后重试确认。')
          } finally { if (mounted.current) setRemoving(false) }
        } }, '确认结束并移除')],
      }, [
        h('p', { key: 'job' }, `${removal.id} · ${removal.project} · 第 ${removal.round} 轮`),
        h('p', { key: 'help' }, '如果已有 DSH 会话，请先停止执行并清空待批准操作。没有保存会话 ID，也可能在创建中断前产生过会话，请先检查。结束后请重新发送链接，不要回复旧任务消息。'),
        h('label', { key: 'confirmation', className: 'bt-project-check' }, [h('input', { key: 'checkbox', type: 'checkbox', checked: confirmed, disabled: removing, onChange: event => setConfirmed(event.target.checked) }), '我已确认该任务没有正在运行或等待批准的 Agent 操作。']),
        removalError ? h('p', { key: 'error', role: 'alert', className: 'bt-form-error' }, removalError) : null,
      ])
      return h(Dialog, {
        key: 'list',
        title: '自动任务', description: '本机已接单的飞书任务，每 2 秒刷新，最多显示 100 条；需要检查的任务优先显示。', close, wide: true,
        footer: [h(Button, { key: 'refresh', ref: previewFocus, icon: 'refresh', onClick: load }, '刷新自动任务'), h(Button, { key: 'close', onClick: close }, '关闭')],
      }, [
        completion ? h('p', { key: 'completed', role: 'status' }, completion) : null,
        jobs.some(job => job.status === 'needs_review') ? h('p', { key: 'paused', className: 'bt-form-error', role: 'status' }, '部分任务需要人工检查，不会自动重跑；其他任务可在可用并发名额内继续。无法确认仍在运行的会话会保留其名额。') : null,
        snapshot ? h('p', { key: 'capacity' }, `本机最多同时执行 ${snapshot.maxConcurrentJobs ?? 1} 个任务；固定端口预览每次服务一个任务。`) : null,
        preview.state === 'starting' || preview.state === 'ready' ? h('p', { key: 'preview', role: 'status' }, `当前预览：${preview.jobId} · ${preview.mode === 'agent' ? 'Agent 验证占用' : '人工验收'} · ${preview.state === 'ready' ? '已就绪' : '启动中'}`) : preview.state === 'failed' ? h('p', { key: 'preview-error', className: 'bt-form-error', role: 'status' }, '预览服务未就绪或已退出，请检查本机环境后重新启动。') : null,
        snapshot?.dispatch?.state === 'configuration_error' ? h('p', { key: 'configuration', className: 'bt-form-error' }, '自动接单配置无法加载，请检查「自动接单配置」和本机私有文件。') : null,
        snapshot?.dispatch?.enabled === false ? h('p', { key: 'disabled' }, '当前未启用自动接单，仍可查看本机历史任务。') : null,
        error || navigationError ? h('p', { key: 'error', className: 'bt-form-error', role: 'alert' }, error || navigationError) : null,
        loading ? h('p', { key: 'loading' }, '正在读取本机自动任务…') : snapshot && !jobs.length ? h(Empty, { key: 'empty', title: '暂无本机自动任务', description: '任务被这台设备接单后显示在这里。飞书排队中的任务尚未生成本机记录。' }) : null,
        h('ul', { key: 'jobs', className: 'bt-dispatch-list', 'aria-label': '本机自动任务' }, jobs.map(job => h('li', { key: job.id, className: 'bt-dispatch-job' }, [
          h('div', { key: 'head', className: 'bt-dispatch-head' }, [h('h3', { key: 'id' }, job.id), h('span', { key: 'status', role: 'status' }, labels[job.status] ?? '未知状态')]),
          h('p', { key: 'project' }, `项目 ${job.project} · 第 ${job.round} 轮`),
          h('p', { key: 'progress' }, job.progress ? job.progress.label + (job.progress.repositoryKey ? ' · ' + job.progress.repositoryKey : '') : phases[job.phase] ?? labels[job.phase] ?? '阶段未记录'),
          job.summary ? h('p', { key: 'summary', style: { whiteSpace: 'pre-wrap' } }, job.summary) : null,
          job.reportPending ? h('p', { key: 'report', role: 'status' }, '状态等待上报服务端；会重试上报，不会重新执行任务。') : null,
          job.warning ? h('p', { key: 'warning', className: 'bt-form-error', role: 'status' }, job.warning) : null,
          job.failure ? h('p', { key: 'failure', className: 'bt-form-error' }, job.failure.message) : job.status === 'needs_review' && !job.warning ? h('p', { key: 'legacy', className: 'bt-form-error' }, '此记录未保留失败原因；旧版本未记录具体异常，无法还原失败原因。') : null,
          job.sessionId ? h(Button, { key: 'session', icon: 'arrow', busy: opening === job.id, disabled: !!opening, onClick: async () => {
            setOpening(job.id)
            setNavigationError('')
            await locateSession(job.sessionId, message => { if (mounted.current) setNavigationError(message) })
            if (mounted.current) setOpening('')
          } }, '打开会话') : h('p', { key: 'no-session' }, '尚无可定位的 DSH 会话记录。'),
          !job.sessionId && (job.phase === 'creating' || job.progress?.stage === 'create_session') ? h('p', { key: 'uncertain' }, '会话创建结果未确认，请先检查 DSH 现有会话；不要重复执行。') : null,
          job.workspaceReady ? h('div', { key: 'workspace', className: 'bt-project-line' }, [
            h(Button, { key: 'open', icon: 'folder', disabled: previewBusy, onClick: async () => {
              setNavigationError('')
              try { await call({ action: 'dispatch.workspace.open', jobId: job.id }) } catch { if (mounted.current) setNavigationError('工作目录无法打开，请检查保留的任务 worktree。') }
            } }, '打开工作目录'),
            !['running', 'claimed', 'cancelled'].includes(job.status) ? h(Button, { key: 'preview', busy: previewBusy, disabled: previewBusy, onClick: () => {
              if (['ready', 'starting'].includes(preview.state) && preview.jobId !== job.id) {
                if (preview.mode === 'agent') setNavigationError(previewErrors.preview_agent_busy)
                else setPreviewSwitch({ job, previousId: preview.jobId })
              } else previewOperation('dispatch.preview.start', job)
            } }, '本机验收') : null,
          ]) : null,
          preview.jobId === job.id && preview.state === 'ready' ? h('div', { key: 'preview-ready', className: 'bt-project-line' }, [
            preview.url && /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\//.test(preview.url) ? h('a', { key: 'link', href: preview.url, target: '_blank', rel: 'noreferrer' }, '打开本机预览') : null,
            preview.mode !== 'agent' ? h(Button, { key: 'stop', disabled: previewBusy, onClick: () => previewOperation('dispatch.preview.stop', job) }, '停止预览') : null,
          ]) : null,
          job.removalPending ? h('p', { key: 'pending', role: 'status' }, '结束操作等待确认，记录保留；只会重试结束确认，不会重跑业务。') : null,
          job.status === 'needs_review' ? h(Button, { key: 'remove', tone: 'danger', disabled: !!opening || removing, onClick: () => { setRemoval(job); setConfirmed(false); setRemovalError('') } }, job.removalPending ? '重试确认结束' : '结束并移除') : null,
        ]))),
      ])
    }

    function Panel({ embedded = false } = {}) {
      const isOpen = useSyncExternalStore(subscribe, openSnapshot)
      const active = embedded || isOpen
      const [data, setData] = useState(null)
      const [tab, setTab] = useState('incoming')
      const [roomCode, setRoomCode] = useState('')
      const [query, setQuery] = useState('')
      const [onlyAttention, setOnlyAttention] = useState(false)
      const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
      const [selected, setSelected] = useState(null)
      const [detail, setDetail] = useState(null)
      const [detailBusy, setDetailBusy] = useState(false)
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState(null)
      const [modal, setModal] = useState(null)
      const [roomInput, setRoomInput] = useState('')
      const [draft, setDraft] = useState(newDraft)
      const [draftError, setDraftError] = useState('')
      const [uncertain, setUncertain] = useState(false)
      const [missingSessions, setMissingSessions] = useState({})
      const [briefEdits, setBriefEdits] = useState({})
      const ref = useRef(null)
      const busyRef = useRef(false)
      const refreshSequence = useRef(0)
      const detailSequence = useRef(0)
      const selectedRef = useRef(selected)
      selectedRef.current = selected
      const onKeyDown = useFocusTrap(ref, embedded ? false : (isOpen && !modal), () => setOpen(false))

      const refresh = useCallback(async () => {
        const sequence = ++refreshSequence.current
        try {
          const next = await call({ action: 'snapshot' })
          if (sequence === refreshSequence.current) setData(next)
        } catch (error) {
          if (sequence === refreshSequence.current) setNotice({ tone: 'error', message: error.message })
        }
      }, [])

      useEffect(() => {
        if (!active) return undefined
        let timer
        let mounted = true
        async function poll() { await refresh(); if (mounted) timer = setTimeout(poll, 5000) }
        poll()
        return () => { mounted = false; clearTimeout(timer) }
      }, [active, refresh])

      const online = data?.connection?.state === 'online'
      const rooms = data?.rooms ?? []
      const allTasks = data?.tasks ?? []
      const local = data?.local ?? {}
      const room = rooms.find(item => item.code === roomCode)
      const incoming = allTasks.filter(task => task.to.userId === data?.userId && visibilityFor(task, data?.userId) === 'active')
      const outgoing = allTasks.filter(task => task.from.userId === data?.userId && visibilityFor(task, data?.userId) === 'active')
      const archived = allTasks.filter(task => visibilityFor(task, data?.userId) === 'archived')
      const attention = task => task.status === 'pending' || task.status === 'accepted' && ['unsubmitted', 'needs-review'].includes(local[task.taskId]?.phase ?? 'needs-review')
      const unread = incoming.filter(attention).length
      useEffect(() => { setAttentionCount(unread) }, [unread])
      const rows = (tab === 'incoming' ? incoming : tab === 'outgoing' ? outgoing : archived).filter(task => !roomCode || task.room === roomCode).filter(task => !onlyAttention || (tab === 'incoming' ? attention(task) : task.status === 'pending')).filter(task => [task.title, task.from.displayName, task.to.displayName].some(value => String(value ?? '').toLowerCase().includes(query.toLowerCase()))).sort((a, b) => b.createdAt - a.createdAt)
      const task = rows.find(item => item.taskId === selected)
      const record = local[selected] ?? detail?.local
      const mine = task?.to.userId === data?.userId
      const executionBrief = record?.executionBrief ?? briefEdits[selected] ?? detail?.executionBrief ?? detail?.brief ?? ''
      const executionBriefBytes = new TextEncoder().encode(executionBrief).length
      const executionBriefInvalid = !executionBrief.trim() || executionBriefBytes > 8192
      const connectionText = online ? '已连接' : ['connecting', 'authenticating', 'reconnecting'].includes(data?.connection?.state) ? '正在连接' : data ? '未连接' : '连接中'
      const modalClose = () => { if (!busyRef.current) { setModal(null); setRoomInput('') } }

      async function revealSession(sessionId, reportError = message => setNotice({ tone: 'error', message })) {
        try {
          await openSession(sessionId)
          setModal(null)
          setOpen(false)
        } catch {
          reportError('会话已保留，暂时无法打开。请稍后重试。')
        }
      }

      async function locateSession(sessionId, reportError = message => setNotice({ tone: 'error', message })) {
        if (missingSessions[sessionId]) { reportError('会话已删除，无法定位。'); return }
        try {
          const result = await call({ action: 'session', sessionId })
          if (!result.exists) {
            setMissingSessions(previous => ({ ...previous, [sessionId]: true }))
            reportError('会话已删除，无法定位。')
            return
          }
          await revealSession(sessionId, reportError)
        } catch {
          reportError('暂时无法确认会话状态，请稍后重试。')
        }
      }

      async function loadDetail(id) {
        const sequence = ++detailSequence.current
        setDetailBusy(true)
        try {
          const next = await call({ action: 'detail', taskId: id })
          if (sequence === detailSequence.current && selectedRef.current === id) setDetail(next)
        } catch (error) {
          if (sequence === detailSequence.current && selectedRef.current === id) { setDetail(null); setNotice({ tone: 'error', message: error.message }) }
        } finally { if (sequence === detailSequence.current) setDetailBusy(false) }
      }
      function selectTask(id) {
        selectedRef.current = id
        setSelected(id)
        setDetail(null)
        loadDetail(id)
      }
      async function run(body) {
        if (busyRef.current) return { ok: false }
        busyRef.current = true
        setBusy(body.action)
        try {
          const result = await call(body)
          await refresh()
          if (result.record) setData(previous => previous ? { ...previous, local: { ...previous.local, [body.taskId]: result.record } } : previous)
          return result
        } catch (error) {
          setNotice({ tone: 'error', message: error.message })
          if (error.data?.code === 'cwd-changed' && body.taskId && selectedRef.current === body.taskId) await loadDetail(body.taskId)
          await refresh()
          return { ...error.data, ok: false, error: error.message }
        } finally {
          busyRef.current = false
          setBusy('')
        }
      }
      async function submitDraft() {
        if (busyRef.current) return
        const result = await run({ action: 'send', ...draft })
        if (result.ok) {
          setDraft(newDraft(roomCode))
          setUncertain(false)
          setDraftError('')
          setModal(null)
          setTab('outgoing')
          setNotice({ tone: 'success', message: '接力已送出，等待对方确认。' })
        } else {
          const unknown = Boolean(result.taskId) || ['timeout', 'internal', 'connection-closed'].includes(result.code)
          setUncertain(unknown)
          setDraftError(unknown ? '投递结果暂未确认。内容已保留，重试会使用同一个任务标识。' : result.error ?? '发送未完成，内容已保留。')
        }
      }
      function updateDraft(field, value) {
        if (busyRef.current || uncertain) return
        setDraft(previous => {
          const next = { ...previous, [field]: value, taskId: uncertain ? previous.taskId : crypto.randomUUID() }
          if (field === 'room') { next.to = ''; next.env = '' }
          if (field === 'to') {
            const member = rooms.find(room => room.code === previous.room)?.members.find(entry => entry.userId === value)
            next.env = member?.environments?.length === 1 ? member.environments[0].key : ''
          }
          return next
        })
        if (!uncertain) setDraftError('')
      }
      function separateDraft() {
        if (busyRef.current) return
        setDraft(newDraft(rooms.some(item => item.code === roomCode) ? roomCode : ''))
        setUncertain(false)
        setDraftError('')
        setNotice({ tone: 'success', message: '原投递记录已保留，可在“已发出的”中继续确认。当前是独立的新任务。' })
      }
      function switchTab(value) { setTab(value); setSelected(null); setDetail(null); setOnlyAttention(false) }
      function confirm(kind, item) { setModal({ kind, task: item }) }
      async function restoreTask(item) {
        const result = await run({ action: 'restore', taskId: item.taskId })
        if (result.ok) {
          if (selected === item.taskId) { setSelected(null); setDetail(null) }
          setNotice({ tone: 'success', message: '任务已恢复，关联会话保持原样。' })
        }
      }
      async function finishStart(result) {
        const sessionId = result.sessionId ?? result.record?.sessionId
        if (sessionId) await revealSession(sessionId)
        else setNotice({ tone: 'success', message: '任务已接手，消息已提交到新的 DSH 会话。' })
      }
      async function approve() {
        const result = await run({ action: 'accept', taskId: task.taskId, cwd: detail.cwd, brief: executionBrief })
        if (result.ok) await finishStart(result)
      }
      async function retrySendTask(item) {
        const result = await run({ action: 'retry-send', taskId: item.taskId })
        if (!result.ok) return
        if (draft.taskId === item.taskId) { setDraft(newDraft(roomCode)); setUncertain(false); setDraftError('') }
        setNotice({ tone: 'success', message: '投递已确认。' })
      }

      if (!active) return null

      const renderTask = item => {
        const inbound = item.to.userId === data?.userId
        const person = inbound ? item.from : item.to
        const removed = visibilityFor(item, data?.userId) === 'archived'
        const peerVisibility = inbound ? item.fromVisibility : item.toVisibility
        const sessionId = local[item.taskId]?.sessionId
        const sessionAction = sessionId
          ? missingSessions[sessionId]
            ? h('span', { key: 'locate', className: 'bt-task-link deleted' }, '会话已删除')
            : h('button', { key: 'locate', type: 'button', className: 'bt-task-link', onClick: event => { event.stopPropagation(); locateSession(sessionId) } }, '定位会话')
          : null
        return h('div', {
          key: item.taskId, role: 'button', tabIndex: 0,
          className: 'bt-task' + (selected === item.taskId ? ' selected' : ''),
          'aria-pressed': selected === item.taskId,
          onClick: () => selectTask(item.taskId),
          onKeyDown: event => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectTask(item.taskId) } },
        }, [
          h('div', { key: 'top', className: 'bt-task-top' }, [h('span', { key: 'p', className: 'bt-person' }, [h(Avatar, { key: 'a', name: person.displayName }), person.displayName]), h('div', { key: 'actions', className: 'bt-task-actions' }, [
            h('time', { key: 'time', className: 'bt-time', dateTime: new Date(item.createdAt).toISOString() }, relative(item.createdAt)),
            removed ? h(IconButton, { key: 'restore', label: '恢复任务', icon: 'refresh', disabled: !!busy || !online, onClick: event => { event.stopPropagation(); restoreTask(item) } }) : null,
            h(IconButton, { key: 'delete', label: removed ? '永久删除任务' : '删除任务', icon: 'trash', disabled: !!busy || !online, onClick: event => { event.stopPropagation(); confirm(removed ? 'delete' : 'archive', item) } }),
          ])]),
          h('div', { key: 'title', className: 'bt-task-title' }, item.title),
          h('div', { key: 'bottom', className: 'bt-task-bottom' }, [h('span', { key: 'env', className: 'bt-env' }, [h(Icon, { key: 'i', name: 'folder' }), item.env]), h('div', { key: 'badges', className: 'bt-task-badges' }, [sessionAction, h(Badge, { key: 'status', value: removed ? { text: '已删除', tone: '' } : statusFor(item, local[item.taskId], inbound) })])]),
          peerVisibility && peerVisibility !== 'active' ? h('div', { key: 'peer', className: 'bt-delete-note' }, peerVisibility === 'deleted' ? '对方已永久删除' : '对方已移入已删除') : null,
        ])
      }

      const renderDetail = () => {
        if (!task) return h(Empty, { title: '选择一条接力任务', description: '查看任务说明与执行目录，确认后再开始。' })
        const person = mine ? task.from : task.to
        const removed = visibilityFor(task, data?.userId) === 'archived'
        const canAccept = !removed && mine && task.status === 'pending'
        const editable = canAccept && record?.executionBrief === undefined
        const revised = mine && executionBrief !== detail?.brief
        let footerAction
        if (removed) {
          footerAction = h('div', { className: 'bt-detail-buttons' }, [
            h(Button, { key: 'restore', tone: 'primary', disabled: !!busy || !online, onClick: () => restoreTask(task) }, '恢复任务'),
            h(Button, { key: 'delete', tone: 'danger', disabled: !!busy || !online, onClick: () => confirm('delete', task) }, '永久删除'),
          ])
        } else if (canAccept) {
          footerAction = h('div', { key: 'actions', className: 'bt-detail-buttons' }, [
            h(Button, { key: 'reject', disabled: !!busy || !online, onClick: () => confirm('decline', task) }, '拒绝'),
            h(Button, { key: 'accept', tone: 'primary', icon: 'arrow', busy: busy === 'accept', disabled: !!busy || !online || detailBusy || !detail?.cwd || detail?.task?.taskId !== selected || executionBriefInvalid, onClick: approve }, busy === 'accept' ? '正在启动…' : '接受并启动'),
          ])
        } else if (mine && record?.phase === 'unsubmitted' && task.status === 'accepted') {
          footerAction = h(Button, { key: 'resume', tone: 'primary full', icon: 'arrow', busy: busy === 'resume', disabled: !!busy || !online || !detail?.cwd || detailBusy || detail?.task?.taskId !== selected, onClick: async () => { const result = await run({ action: 'resume', taskId: task.taskId, cwd: detail.cwd }); if (result.ok) await finishStart(result) } }, '继续启动')
        } else if (mine && record?.phase === 'needs-review') {
          footerAction = h(Button, { key: 'handled', tone: 'full', disabled: !!busy || !online, onClick: () => confirm('handled', task) }, '我已核对并自行处理')
        } else {
          footerAction = h('div', { key: 'terminal', className: 'bt-hint', style: { textAlign: 'center' } }, !mine ? '审批状态会自动更新；对方的会话内容仅对本人可见。' : record?.phase === 'submitted' ? '消息已提交，可在 DSH 侧边栏中查看会话。' : record?.phase === 'handled' ? '已标记为自行处理，不会再次启动。' : task.status === 'declined' ? '你已拒绝这次接力。' : '任务已接手。')
        }
        return [
          h('div', { key: 'body', className: 'bt-detail-inner' }, [
            h('div', { key: 'kicker', className: 'bt-detail-kicker' }, [h('span', { key: 'r' }, task.room + ' / 接力详情'), h('div', { key: 'a', style: { display: 'flex', gap: 5 } }, [h('button', { key: 'back', type: 'button', className: 'bt-icon-button bt-mobile-back', 'aria-label': '返回任务列表', onClick: () => setSelected(null) }, h(Icon, { name: 'back' })), h(CopyButton, { key: 'copy', label: '复制任务标识', value: task.taskId })])]),
            h('h2', { key: 'title', className: 'bt-detail-title' }, task.title),
            h('div', { key: 'person', className: 'bt-detail-person' }, [h(Avatar, { key: 'a', name: person.displayName }), h('div', { key: 'n', style: { flex: 1 } }, [h('strong', { key: 's' }, person.displayName + (mine ? ' 发来的接力' : ' 将收到这次接力')), h('small', { key: 'd' }, relative(task.createdAt) + ' · ' + task.env)]), h(Badge, { key: 'b', value: statusFor(task, record, mine) })]),
            h('div', { key: 'label', className: 'bt-section-label' }, '任务说明'),
            removed ? h('div', { key: 'removed', className: 'bt-delete-note' }, '已从你的列表移除。恢复后可以继续处理，关联会话不会删除。') : null,
            detailBusy ? h('div', { key: 'loading', className: 'bt-hint', role: 'status' }, '正在读取任务说明…') : detail?.task?.taskId === selected ? editable ? h('div', { key: 'editor' }, [
              h('textarea', { key: 'input', className: 'bt-brief-editor', 'aria-label': '启动任务说明', 'aria-describedby': 'bt-brief-edit-hint', value: executionBrief, disabled: !!busy, onChange: event => { if (!busyRef.current) setBriefEdits(previous => ({ ...previous, [selected]: event.target.value })) } }),
              h('div', { key: 'tools', className: 'bt-brief-tools' }, [h('span', { key: 'count', role: executionBriefBytes > 8192 ? 'alert' : undefined }, executionBriefBytes + ' / 8192 字节'), h(Button, { key: 'reset', tone: 'ghost', disabled: !!busy || !revised, onClick: () => setBriefEdits(previous => ({ ...previous, [selected]: detail.brief })) }, '恢复原文')]),
              h('p', { key: 'hint', id: 'bt-brief-edit-hint', className: 'bt-hint' }, '可以先修正目标与完成标准。接受时将使用当前内容启动，不会改写发送方原文。'),
            ]) : h('div', { key: 'brief', className: 'bt-brief' }, mine ? executionBrief : detail.brief) : h('p', { key: 'missing', className: 'bt-hint' }, online ? '暂时无法读取说明，请重新选择这条任务。' : '连接恢复后即可查看任务说明。'),
            detail?.task?.taskId === selected && revised ? h('details', { key: 'original', className: 'bt-original-brief' }, [h('summary', { key: 'title' }, '查看发送方原文'), h('div', { key: 'text', className: 'bt-brief' }, detail.brief)]) : null,
            mine && detail?.task?.taskId === selected ? h('div', { key: 'directory', className: 'bt-directory' }, [h('div', { key: 'h', className: 'bt-directory-head' }, [h(Icon, { key: 'i', name: 'folder' }), '本机执行目录']), detail.cwd ? h('code', { key: 'path', className: 'bt-path' }, detail.cwd) : h('span', { key: 'err', className: 'bt-hint' }, detail.cwdError ?? '该环境尚未配置，请先完善插件配置。')]) : null,
            record?.phase === 'needs-review' ? h('div', { key: 'warning', className: 'bt-warning' }, [h('strong', { key: 't' }, '上次启动结果需要核对'), h('span', { key: 'd' }, record.sessionId ? '请先在 DSH 中检查该会话是否已有消息。确认前不会再次提交。' : '本机缺少完整启动记录，请在 DSH 会话列表中核对并自行处理。')]) : null,
            record?.phase === 'unsubmitted' && task.status === 'accepted' ? h('div', { key: 'retry', className: 'bt-warning' }, [h('strong', { key: 't' }, '已接手，尚未提交消息'), h('span', { key: 'd' }, record.sessionId ? '会话已保留。继续启动会复用同一会话与执行目录。' : '上次启动未完成，确认目录后可以继续。')]) : null,
            record?.sessionId ? h('div', { key: 'session', style: { marginTop: 16, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } }, [
              missingSessions[record.sessionId]
                ? h('span', { key: 'missing', className: 'bt-task-link deleted' }, '会话已删除')
                : h(Button, { key: 'locate', icon: 'arrow', tone: 'ghost', disabled: !online, onClick: () => locateSession(record.sessionId) }, '定位会话'),
              h(CopyButton, { key: 'copy-session', icon: 'copy', tone: 'ghost', value: record.sessionId, label: '复制会话标识' }, '复制会话标识'),
            ]) : null,
          ]),
          h('footer', { key: 'footer', className: 'bt-detail-footer' }, [
            footerAction,
            canAccept ? h('p', { key: 'hint', className: 'bt-hint' }, '接受后才创建会话，并提交上面的任务说明。') : null,
          ]),
        ]
      }

      const renderModal = () => {
        if (!modal) return null
        const cancel = h(Button, { key: 'cancel', disabled: !!busy, onClick: modalClose }, '取消')
        if (modal.kind === 'dispatch') return h(DispatchDialog, { close: modalClose, locateSession })
        if (modal.kind === 'projects') {
          return h(ProjectDialog, { environments: data?.environments ?? [], close: modalClose, onSaved: async result => { setModal(null); setNotice({ tone: 'success', message: result.disabledOnly ? '已保存关闭接单设置，原项目配置保留。请重载 Baton 插件生效。' : '项目配置已保存在本机。请重载 Baton 插件以应用接单设置。' }); await refresh() } })
        }
        if (modal.kind === 'environments') {
          return h(EnvironmentDialog, {
            initial: data?.environments ?? [],
            close: modalClose,
            onSaved: async (next, warning) => {
              setModal(null)
              setNotice({ tone: warning ? 'error' : 'success', message: warning ?? '本机执行环境已保存并同步给队友。' })
              await refresh()
            },
          })
        }
        if (modal.kind === 'archive' || modal.kind === 'delete') {
          const permanent = modal.kind === 'delete'
          return h(Dialog, {
            title: permanent ? '永久删除这条任务？' : '移入已删除？', close: modalClose,
            description: permanent ? '确认后你将无法恢复或继续处理。只有双方都确认永久删除后才会物理清理任务内容。关联的 DSH 会话始终保留。' : '只从你的列表移除，可在“已删除”中恢复。对方的任务和关联会话都不会删除。',
            footer: [cancel, h(Button, { key: 'confirm', tone: 'danger', busy: !!busy, disabled: !!busy || !online, onClick: async () => {
              const result = await run({ action: modal.kind, taskId: modal.task.taskId, confirmed: true })
              if (!result.ok) return
              setModal(null)
              if (selected === modal.task.taskId) { setSelected(null); setDetail(null) }
              setNotice({ tone: 'success', message: permanent ? result.purged ? '双方均已确认，任务内容已清理。关联会话保留。' : '你已永久删除，等待对方确认后清理任务内容。关联会话保留。' : '已移入“已删除”，可以恢复或再次确认永久删除。' })
            } }, permanent ? '确认永久删除' : '确认删除')],
          }, h('p', { className: 'bt-hint' }, modal.task.title))
        }
        if (modal.kind === 'send') {
          const selectedRoom = rooms.find(item => item.code === draft.room)
          const members = selectedRoom?.members.filter(member => member.userId !== data?.userId) ?? []
          const recipient = members.find(member => member.userId === draft.to)
          const recipientEnvironments = recipient?.environments ?? []
          const envInvalid = recipient !== undefined && recipientEnvironments.length > 0 && !recipientEnvironments.some(env => env.key === draft.env)
          const originalSaved = [...(data?.outbox ?? []), ...allTasks].some(item => item.taskId === draft.taskId)
          return h(Dialog, { title: '发起一次接力', description: '把任务说明交给一位队友，由对方确认后开始。', close: modalClose, footer: [cancel, h(Button, { key: 'send', tone: 'primary', icon: 'send', busy: busy === 'send', disabled: !!busy || !online || !draft.room || !draft.to || !recipient || envInvalid || !/^[A-Za-z0-9_-]{1,64}$/.test(draft.env) || !draft.title.trim() || !draft.brief.trim() || new TextEncoder().encode(draft.brief).length > 8192, onClick: submitDraft }, uncertain ? '确认并重试投递' : '发送接力')] }, [
            draftError ? h('div', { key: 'error', className: 'bt-form-error', role: 'alert' }, draftError) : null,
            uncertain ? h('div', { key: 'separate', className: 'bt-warning' }, [
              h('span', { key: 'hint' }, originalSaved ? '原投递可能已送达。可保留记录并另建独立任务，请避免重复交办同一工作。' : '原投递记录尚未确认，请先重试或刷新，确认保存后即可另建任务。'),
              h(Button, { key: 'new', disabled: !!busy || !originalSaved, onClick: separateDraft }, '保留原投递，另建接力'),
            ]) : null,
            h('div', { key: 'people', className: 'bt-two-fields' }, [
              h(Field, { key: 'room', label: '协作房间' }, h('select', { value: draft.room, disabled: uncertain || !!busy, onChange: event => updateDraft('room', event.target.value) }, [h('option', { key: 'empty', value: '' }, '选择房间'), ...rooms.map(item => h('option', { key: item.code, value: item.code }, item.name))])),
              h(Field, { key: 'to', label: '交给谁' }, h('select', { value: draft.to, disabled: uncertain || !!busy, onChange: event => updateDraft('to', event.target.value) }, [h('option', { key: 'empty', value: '' }, '选择成员'), ...members.map(member => h('option', { key: member.userId, value: member.userId }, member.displayName + ' · ' + member.userId.slice(0, 8) + (member.online ? '' : ' · 离线')))])),
            ]),
            h(Field, { key: 'title', label: '任务标题' }, h('input', { value: draft.title, maxLength: 120, disabled: uncertain || !!busy, placeholder: '例如：完成登录页的接口联调', onChange: event => updateDraft('title', event.target.value) })),
            h(Field, { key: 'env', label: '对方的执行环境', hint: !recipient ? '先选择接收人。' : recipientEnvironments.length ? '对方配置的环境；对方会映射到自己的本机目录。' : '对方还没有上报执行环境，可先手动填写 key，建议让对方在顶栏「本机执行环境」中添加。' }, h(EnvPicker, { value: draft.env, options: recipientEnvironments, disabled: !recipient || uncertain || !!busy, onChange: value => updateDraft('env', value) })),
            h(Field, { key: 'brief', label: '任务说明', hint: '说明目标、完成标准和必要背景。' + new TextEncoder().encode(draft.brief).length + ' / 8192 字节' }, h('textarea', { value: draft.brief, disabled: uncertain || !!busy, placeholder: '请描述任务目标与完成标准…', onChange: event => updateDraft('brief', event.target.value) })),
          ])
        }
        if (modal.kind === 'create' || modal.kind === 'join') {
          const creating = modal.kind === 'create'
          return h(Dialog, { title: creating ? '创建协作房间' : '加入协作房间', description: creating ? '创建后，把房间号分享给队友。每个房间最多 10 人。' : '向队友获取六位房间号，即可加入协作。', close: modalClose, footer: [cancel, h(Button, { key: 'ok', tone: 'primary', busy: !!busy, disabled: !!busy || !online || !roomInput.trim(), onClick: async () => { const result = await run(creating ? { action: 'create', name: roomInput.trim() } : { action: 'join', code: roomInput.trim().toUpperCase() }); if (result.ok) { setRoomCode(result.code ?? ''); setModal(null); setRoomInput(''); setNotice({ tone: 'success', message: creating ? '房间已创建，邀请队友开始协作吧。' : '已加入房间。' }) } } }, creating ? '创建房间' : '加入房间')] }, h(Field, { label: creating ? '房间名称' : '房间号' }, h('input', { autoFocus: true, value: roomInput, maxLength: creating ? 40 : 8, placeholder: creating ? '例如：产品与研发' : 'ABC234', onChange: event => setRoomInput(creating ? event.target.value : event.target.value.toUpperCase()) })))
        }
        if (modal.kind === 'rooms') {
          return h(Dialog, { title: '协作房间', description: '选择房间筛选任务，或创建、加入新的房间。', close: modalClose, footer: [h(Button, { key: 'create', disabled: !online, icon: 'plus', onClick: () => setModal({ kind: 'create' }) }, '创建房间'), h(Button, { key: 'join', disabled: !online, onClick: () => setModal({ kind: 'join' }) }, '加入房间')] }, [
            h(Button, { key: 'all', onClick: () => { setRoomCode(''); setSelected(null); setModal(null) } }, '全部接力'),
            ...rooms.map(item => h('div', { key: item.code, style: { display: 'flex', gap: 8 } }, [h(Button, { key: 'room', tone: 'full', onClick: () => { setRoomCode(item.code); setSelected(null); setModal(null) } }, item.name + ' · ' + item.code), h(IconButton, { key: 'manage', label: '管理房间 ' + item.name, icon: 'dots', onClick: () => setModal({ kind: 'room', code: item.code }) })])),
          ])
        }
        if (modal.kind === 'room') {
          const item = rooms.find(entry => entry.code === modal.code)
          if (!item) return h(Dialog, { title: '房间已移除', description: '这个房间已被其他成员解散或移除。已收到的任务仍可继续处理。', close: modalClose, footer: [h(Button, { key: 'close', onClick: modalClose }, '完成')] })
          return h(Dialog, { title: item.name, description: item.members.length + ' / 10 位成员 · 房间号仅用于加入', close: modalClose, footer: [h(Button, { key: 'exit', tone: 'danger', disabled: !!busy || !online, onClick: () => setModal({ kind: item.ownerId === data.userId ? 'disband' : 'leave', room: item }) }, item.ownerId === data.userId ? '解散房间' : '离开房间'), h(Button, { key: 'done', onClick: modalClose }, '完成')] }, [
            h('div', { key: 'code', className: 'bt-room-code' }, [h('code', { key: 'c' }, item.code), h(CopyButton, { key: 'copy', label: '复制房间号', value: item.code })]),
            h('div', { key: 'members' }, item.members.map(member => h('div', { key: member.userId, className: 'bt-room-member' }, [h(Avatar, { key: 'a', name: member.displayName }), h('div', { key: 'n' }, [h('div', { key: 'name' }, member.displayName + (member.userId === item.ownerId ? ' · 房主' : '')), h('div', { key: 'id', className: 'bt-profile-id' }, member.userId.slice(0, 8) + ' · ' + (member.online ? '在线' : '离线'))]), h(CopyButton, { key: 'copy', label: '复制 ' + member.displayName + ' 的 userId', value: member.userId })]))),
          ])
        }
        const texts = {
          decline: ['拒绝这次接力？', '对方会看到你已拒绝。不会创建或启动会话。', '确认拒绝'],
          handled: ['确认已核对并自行处理？', '这只会收起本机警告，不会提交消息，也不会再次启动任务。', '确认已处理'],
          disband: ['解散这个房间？', '所有成员将离开房间。已经投递的任务仍可继续处理。', '确认解散'],
          leave: ['离开这个房间？', '离开后无法发送新任务，已经收到的任务仍可处理。', '确认离开'],
        }
        const [title, description, label] = texts[modal.kind]
        return h(Dialog, { title, description, close: modalClose, footer: [cancel, h(Button, { key: 'ok', tone: modal.kind === 'handled' ? 'primary' : 'danger', busy: !!busy, disabled: !!busy || !online, onClick: async () => { const result = await run(modal.task ? { action: modal.kind, taskId: modal.task.taskId, confirmed: true } : { action: modal.kind, code: modal.room.code }); if (result.ok) { setModal(null); if (modal.room?.code === roomCode) setRoomCode(''); setNotice({ tone: 'success', message: modal.kind === 'handled' ? '已标记为自行处理。' : modal.kind === 'decline' ? '已拒绝这次接力。' : '房间已更新。' }) } } }, label)] }, h('p', { style: { margin: 0, color: 'var(--bt-muted)', fontSize: '0.75rem', lineHeight: 1.8 } }, modal.task?.title ?? modal.room?.name))
      }

      const shell = h('section', { ref, onKeyDown, className: 'bt-shell' + (embedded ? ' bt-embedded' : ''), role: embedded ? undefined : 'dialog', 'aria-modal': embedded ? undefined : true, 'aria-label': 'Baton 接力', style: { position: 'relative' } }, [
        h('header', { key: 'top', className: 'bt-topbar' }, [h('div', { key: 'brand', className: 'bt-brand' }, [h('span', { key: 'mark', className: 'bt-mark', 'aria-hidden': true }), h('span', { key: 'name', className: 'bt-wordmark' }, ['Baton', h('small', { key: 'cn' }, '接力')])]), h('div', { key: 'actions', className: 'bt-top-actions' }, [h('button', { key: 'rooms', className: 'bt-icon-button bt-mobile-back', type: 'button', 'aria-label': '协作房间', onClick: () => setModal({ kind: 'rooms' }) }, h(Icon, { name: 'people' })), h('span', { key: 'status', className: 'bt-connection', role: 'status' }, [h('span', { key: 'dot', className: 'bt-dot' + (online ? ' online' : '') }), connectionText]), h('span', { key: 'line', className: 'bt-divider' }), h(IconButton, { key: 'envs', label: '配置执行环境', icon: 'folder', onClick: () => setModal({ kind: 'environments' }) }), h(IconButton, { key: 'projects', label: '自动接单配置', icon: 'branch', onClick: () => setModal({ kind: 'projects' }) }), h(IconButton, { key: 'dispatch', label: '自动任务', icon: 'clock', onClick: () => setModal({ kind: 'dispatch' }) }), h(IconButton, { key: 'refresh', label: '刷新接力', icon: 'refresh', onClick: refresh }), embedded ? null : h(IconButton, { key: 'close', label: '关闭接力', icon: 'close', onClick: () => setOpen(false) })])]),
        h('div', { key: 'body', className: 'bt-body' }, [
          h('aside', { key: 'sidebar', className: 'bt-sidebar' + (sidebarCollapsed ? ' collapsed' : ''), 'aria-label': '协作房间' }, [
            h('div', { key: 'caption', className: 'bt-nav-heading' }, [h('span', { key: 'text', className: 'bt-nav-caption' }, 'WORKSPACE'), h(IconButton, { key: 'toggle', label: sidebarCollapsed ? '展开接力导航' : '收起接力导航', icon: 'chevron', 'aria-expanded': !sidebarCollapsed, style: { transform: sidebarCollapsed ? 'rotate(180deg)' : undefined }, onClick: () => setSidebarCollapsed(value => !value) })]),
            h('button', { key: 'all', type: 'button', className: 'bt-nav' + (!roomCode ? ' active' : ''), onClick: () => { setRoomCode(''); setSelected(null) } }, [h(Icon, { key: 'i', name: 'inbox' }), '全部接力', unread ? h('span', { key: 'count', className: 'bt-count' }, unread) : null]),
            h('div', { key: 'heading', className: 'bt-sidebar-heading' }, [h('span', { key: 't' }, '协作房间'), h('span', { key: 'n' }, String(rooms.length))]),
            h('div', { key: 'rooms', className: 'bt-room-list' }, rooms.length ? rooms.map(item => h('div', { key: item.code, className: 'bt-room-row' + (roomCode === item.code ? ' active' : '') }, [h('button', { key: 'select', type: 'button', className: 'bt-room', onClick: () => { setRoomCode(item.code); setSelected(null) } }, [h('span', { key: 'symbol', className: 'bt-room-symbol' }, '#'), h('div', { key: 'text', style: { minWidth: 0 } }, [h('div', { key: 'name', className: 'bt-room-name' }, item.name), h('div', { key: 'meta', className: 'bt-room-meta' }, item.members.filter(member => member.online).length + ' 人在线 · ' + item.code)])]), h(IconButton, { key: 'more', label: '管理房间 ' + item.name, icon: 'dots', onClick: () => setModal({ kind: 'room', code: item.code }) })])) : h('p', { className: 'bt-hint', style: { padding: '0 12px' } }, '创建或加入房间，开始第一次接力。')),
            h('div', { key: 'actions', className: 'bt-room-actions' }, [h(Button, { key: 'create', icon: 'plus', disabled: !online, onClick: () => { setRoomInput(''); setModal({ kind: 'create' }) } }, '创建'), h(Button, { key: 'join', disabled: !online, onClick: () => { setRoomInput(''); setModal({ kind: 'join' }) } }, '加入')]),
            h('div', { key: 'profile', className: 'bt-profile' }, [h(Avatar, { key: 'a', name: data?.displayName }), h('div', { key: 'n', style: { minWidth: 0, flex: 1 } }, [h('div', { key: 'name', className: 'bt-profile-name' }, data?.displayName ?? '正在加载'), h('div', { key: 'id', className: 'bt-profile-id' }, data?.userId?.slice(0, 8) ?? '—')]), h(CopyButton, { key: 'copy', label: '复制我的 userId', value: String(data?.userId ?? ''), disabled: !data?.userId })]),
          ]),
          h('main', { key: 'main', className: 'bt-workspace' }, [
            h('div', { key: 'head', className: 'bt-page-head' }, [h('div', { key: 'title', className: 'bt-page-title-row' }, [h('h1', { key: 'h', className: 'bt-page-title' }, room?.name ?? '团队收件箱'), h(Button, { key: 'send', tone: 'primary', icon: 'plus', disabled: !online || !rooms.length, onClick: () => { if (!draft.room && roomCode) setDraft(previous => ({ ...previous, room: roomCode })); setModal({ kind: 'send' }) } }, '发起接力')]), h('p', { key: 'subtitle', className: 'bt-page-subtitle' }, '收到的任务，始终由你确认后启动。'), h('nav', { key: 'tabs', className: 'bt-tabs', 'aria-label': '任务方向' }, [h('button', { key: 'in', type: 'button', className: 'bt-tab' + (tab === 'incoming' ? ' active' : ''), onClick: () => switchTab('incoming') }, ['收件箱', h('span', { key: 'count', className: 'bt-count' }, incoming.length)]), h('button', { key: 'out', type: 'button', className: 'bt-tab' + (tab === 'outgoing' ? ' active' : ''), onClick: () => switchTab('outgoing') }, ['已发出的', h('span', { key: 'count', className: 'bt-count' }, outgoing.length + (data?.outbox?.length ?? 0))]), h('button', { key: 'archived', type: 'button', className: 'bt-tab' + (tab === 'archived' ? ' active' : ''), onClick: () => switchTab('archived') }, ['已删除', h('span', { key: 'count', className: 'bt-count' }, archived.length)])])]),
            notice ? h('div', { key: 'notice', className: 'bt-message ' + notice.tone, role: notice.tone === 'error' ? 'alert' : 'status' }, [h(Icon, { key: 'i', name: notice.tone === 'success' ? 'check' : 'warning' }), h('span', { key: 't' }, notice.message), h(IconButton, { key: 'x', label: '关闭提示', icon: 'close', onClick: () => setNotice(null) })]) : null,
            !online && data ? h('div', { key: 'offline', className: 'bt-message' }, [h(Icon, { key: 'i', name: 'warning' }), h('span', { key: 't' }, '暂时无法连接接力服务。已显示的任务会保留，恢复连接后即可操作。')]) : null,
            h('div', { key: 'inbox', className: 'bt-inbox' + (selected ? ' has-selection' : '') }, [
              h('section', { key: 'list', className: 'bt-task-column', 'aria-label': tab === 'incoming' ? '收到的任务' : tab === 'outgoing' ? '发出的任务' : '已删除的任务' }, [
                h('div', { key: 'tools', className: 'bt-list-tools' }, [h('label', { key: 'search', className: 'bt-search' }, [h(Icon, { key: 'i', name: 'search' }), h('input', { key: 'input', value: query, placeholder: '搜索任务或成员', 'aria-label': '搜索任务或成员', onChange: event => setQuery(event.target.value) })]), h('button', { key: 'filter', type: 'button', className: 'bt-filter', 'aria-pressed': onlyAttention, onClick: () => setOnlyAttention(value => !value) }, onlyAttention ? '只看待处理' : '全部状态')]),
                h('div', { key: 'items', className: 'bt-task-list' }, [
                  ...(tab === 'outgoing' ? data?.outbox ?? [] : []).filter(item => !roomCode || item.room === roomCode).map(item => h('div', { key: item.taskId, className: 'bt-pending-send' }, [h('strong', { key: 't' }, item.title), h('span', { key: 'd' }, '投递结果待确认，原任务内容已保留。'), h(Button, { key: 'retry', disabled: !!busy || !online, busy: busy === 'retry-send', onClick: () => retrySendTask(item) }, '确认投递')])),
                  ...rows.map(renderTask),
                  !rows.length && !(tab === 'outgoing' && data?.outbox?.length) ? h(Empty, { key: 'empty', title: query ? '没有找到匹配的任务' : tab === 'incoming' ? '收件箱已清空' : tab === 'archived' ? '没有已删除的任务' : '还没有发出的接力', description: query ? '试试其他标题或成员名称。' : tab === 'archived' ? '首次删除的任务可在这里恢复或永久删除。' : tab === 'incoming' ? '队友发来的接力会出现在这里。' : '点击“发起接力”，把任务交给队友。', icon: tab === 'incoming' ? 'inbox' : 'send' }) : null,
                ]),
              ]),
              h('section', { key: 'detail', className: 'bt-detail', 'aria-label': '任务详情' }, renderDetail()),
            ]),
          ]),
        ]),
        h(React.Fragment, { key: 'modal' }, renderModal()),
      ])
      if (embedded) return h('div', { className: 'bt-panel-page' }, shell)
      return h('div', { className: 'bt-backdrop', onMouseDown: event => { if (event.target === event.currentTarget && !modal) setOpen(false) } }, shell)
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style')
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, 'baton: panel styles')
        openSession = sessionId => {
          const uiWorkspace = ctx.get?.('uiWorkspace')
          if (!uiWorkspace?.openSession) throw new Error('会话导航服务尚未就绪。')
          return uiWorkspace.openSession(sessionId)
        }
        pickDirectory = () => {
          const uiWorkspace = ctx.get?.('uiWorkspace')
          if (!uiWorkspace?.pickDirectory) throw new Error('目录选择器尚未就绪，也可以手动填写绝对路径。')
          return uiWorkspace.pickDirectory()
        }
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'baton', order: 15, label: '接力' }, SidebarBatonIcon))
        ctx.effect(() => () => {
          delete document.documentElement.dataset.batonAttention
          document.documentElement.style.removeProperty('--baton-attention')
        }, 'baton: sidebar badge')
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'baton' }, MainPanel))
      },
    }
  },
})
