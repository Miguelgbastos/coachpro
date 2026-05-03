define(['jquery', 'underscore', 'twigjs'], function($, _, Twig) {
    var EVT_NS = '.coachprowidget';
    var SESSION_KEY = 'coachpro_kommo_auth_v3';
    var DEFAULT_ANALYZE_URL = 'https://app.coachpro.ia.br/api/kommo/widget/analyze';

    var escapeHtml = function(value) {
        if (value == null) {
            return '';
        }
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    };

    var trimStr = function(v) {
        return v == null ? '' : String(v).trim();
    };

    var parseLeadName = function() {
        try {
            var card = typeof AMOCRM !== 'undefined' && AMOCRM.data && AMOCRM.data.current_card;
            if (!card) {
                return '';
            }
            if (card.name) {
                return trimStr(card.name);
            }
            if (card.leads && card.leads.contact && card.leads.contact.name) {
                return trimStr(card.leads.contact.name);
            }
            return '';
        } catch (e) {
            return '';
        }
    };

    var loadCachedSession = function(email) {
        try {
            var raw = localStorage.getItem(SESSION_KEY);
            if (!raw) {
                return null;
            }
            var o = JSON.parse(raw);
            if (trimStr(o.email) !== trimStr(email)) {
                return null;
            }
            var exp = Number(o.expires_at) || 0;
            if (exp && Date.now() / 1000 > exp - 120) {
                return null;
            }
            if (o.access_token) {
                return o;
            }
            return null;
        } catch (e) {
            return null;
        }
    };

    var saveCachedSession = function(email, authPayload) {
        var ttl = Number(authPayload.expires_in) || 3600;
        var expiresAt = Date.now() / 1000 + ttl;
        localStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
                email: trimStr(email),
                access_token: authPayload.access_token,
                refresh_token: authPayload.refresh_token || '',
                expires_at: expiresAt,
            }),
        );
    };

    var coachProPasswordLogin = function(settings) {
        var base = trimStr(settings.supabase_url).replace(/\/$/, '');
        var anon = trimStr(settings.supabase_anon_key);
        var email = trimStr(settings.coachpro_email);
        var password = settings.coachpro_password || '';
        return fetch(base + '/auth/v1/token?grant_type=password', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                apikey: anon,
                Authorization: 'Bearer ' + anon,
            },
            body: JSON.stringify({ email: email, password: password }),
        }).then(function(res) {
            return res.json().then(function(body) {
                if (!res.ok) {
                    var errMsg =
                        (body && (body.error_description || body.msg || body.error)) ||
                        res.statusText ||
                        'Erro de login';
                    throw new Error(errMsg);
                }
                return body;
            });
        });
    };

    var resolveAccessToken = function(settings) {
        var base = trimStr(settings.supabase_url);
        var anon = trimStr(settings.supabase_anon_key);
        var email = trimStr(settings.coachpro_email);
        var password = settings.coachpro_password || '';
        var useJwt = base && anon && email && password.length > 0;
        if (!useJwt) {
            return Promise.resolve(null);
        }
        var cached = loadCachedSession(email);
        if (cached && cached.access_token) {
            return Promise.resolve(cached.access_token);
        }
        return coachProPasswordLogin(settings).then(function(auth) {
            saveCachedSession(email, auth);
            return auth.access_token;
        });
    };

    var buildAjaxHeaders = function(bearerToken) {
        var headers = {};
        if (bearerToken && trimStr(bearerToken)) {
            headers.Authorization = 'Bearer ' + trimStr(bearerToken);
        }
        return headers;
    };

    var validateAuthConfigured = function(settings) {
        var inboundKommo = trimStr(settings.kommo_instance_webhook_url);
        var s = trimStr(settings.supabase_url);
        var k = trimStr(settings.supabase_anon_key);
        var em = trimStr(settings.coachpro_email);
        var pw = settings.coachpro_password || '';
        if (!trimStr(settings.webhook_url)) {
            return 'Informe o endpoint de análise (POST …/api/kommo/widget/analyze).';
        }
        if (!inboundKommo) {
            return 'Informe a URL completa do webhook Kommo CRM gerada no app Coach Pro (Ajustes → Conexões).';
        }
        if (!s || !k || !em || !pw.length) {
            return 'Preencha Supabase URL, chave anon, e-mail e senha da conta Coach Pro.';
        }
        return null;
    };

    var buildIncomingWebhookMarkup = function(settings) {
        var incomingUrl = trimStr(settings.kommo_instance_webhook_url);
        if (!incomingUrl) {
            return '';
        }
        return (
            '<div style="margin-top:12px;padding-top:10px;border-top:1px solid #e1e1e1;font-size:11px;color:#555;">' +
            '<div style="font-weight:bold;margin-bottom:6px;color:#333;">Webhook Kommo → Coach Pro</div>' +
            '<div style="font-size:10px;margin-bottom:6px;line-height:1.35;">Use esta URL nas automações do Kommo (entrada de eventos para o app). É diferente do endpoint de análise IA acima.</div>' +
            '<div style="display:flex;gap:6px;align-items:stretch;">' +
            '<input type="text" readonly id="wt-incoming-webhook" aria-label="URL webhook entrada CRM" style="flex:1;font-size:10px;padding:6px;border:1px solid #ccc;border-radius:4px;" value="' +
            escapeHtml(incomingUrl) +
            '" />' +
            '<button type="button" id="wt-copy-incoming" aria-label="Copiar URL webhook" style="padding:6px 10px;font-size:11px;cursor:pointer;border-radius:4px;border:1px solid #00aeef;background:#00aeef;color:#fff;font-weight:bold;">Copiar</button>' +
            '</div></div>'
        );
    };

    var CustomWidget = function() {
        var self = this;
        this.callbacks = {
            render: function() {
                var settings = self.get_settings ? self.get_settings() : {};
                var incomingBlock = buildIncomingWebhookMarkup(settings);
                self.render_template(
                    {
                        caption: { class_name: 'wt-widget-caption' },
                        body: '',
                        render:
                            '<div style="padding: 15px; background: #fff; border: 1px solid #e1e1e1; border-radius: 8px; font-family: sans-serif;">' +
                            '<h4 style="color: #00aeef; margin: 0 0 10px 0; display: flex; align-items: center;">Coach Pro AI</h4>' +
                            incomingBlock +
                            '<div id="wt-analysis-result" style="font-size: 13px; color: #333; line-height: 1.4; margin-top:12px;">' +
                            'Clique para gerar a estratégia de venda para este lead.</div>' +
                            '<button id="wt-btn-analyze" type="button" style="width: 100%; margin-top: 15px; padding: 12px; background: #1a1a1a; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-weight: bold; font-size: 12px; letter-spacing: 0.5px;">' +
                            'ANALISAR AGORA</button></div>',
                    },
                    {},
                );
                return true;
            },
            init: function() {
                return true;
            },
            bind_actions: function() {
                $(document)
                    .off('click' + EVT_NS, '#wt-copy-incoming')
                    .on('click' + EVT_NS, '#wt-copy-incoming', function() {
                        var el = document.getElementById('wt-incoming-webhook');
                        if (!el) {
                            return;
                        }
                        el.focus();
                        el.select();
                        try {
                            document.execCommand('copy');
                        } catch (e1) {
                            try {
                                navigator.clipboard.writeText(el.value);
                            } catch (e2) {}
                        }
                    });

                $(document)
                    .off('click' + EVT_NS, '#wt-btn-analyze')
                    .on('click' + EVT_NS, '#wt-btn-analyze', function() {
                        var $btn = $(this);
                        var $resultDiv = $('#wt-analysis-result');
                        var leadId = AMOCRM.data.current_card.id;
                        var settings = self.get_settings();
                        var webhookUrl = trimStr(settings.webhook_url) || DEFAULT_ANALYZE_URL;

                        var authErr = validateAuthConfigured(settings);
                        if (authErr) {
                            $resultDiv.html('<b style="color:red;">' + escapeHtml(authErr) + '</b>');
                            return;
                        }

                        if (!webhookUrl) {
                            $resultDiv.html(
                                '<b style="color:red;">Erro: Configure o endpoint de análise nas configurações do widget.</b>',
                            );
                            return;
                        }

                        $btn.text('ESCANEANDO...').prop('disabled', true).css('opacity', '0.7');
                        $resultDiv.html(
                            '<div style="text-align:center; padding: 20px;">Lendo conversa visível na tela...</div>',
                        );

                        var feedElement = document.querySelector(
                            '.js-card-feed, .feed__list, .js-feed-container, .card-main-feed, #feed-container',
                        );
                        var historico_texto = feedElement ? feedElement.innerText : '';
                        historico_texto = historico_texto.replace(/\u0000/g, '').trim();

                        if (!historico_texto || historico_texto.length < 10) {
                            $resultDiv.html(
                                '<b style="color:orange;">Aviso:</b> Nenhuma conversa de chat foi encontrada na tela atual. Role a tela para cima e tente novamente.',
                            );
                            $btn.text('ANALISAR AGORA').prop('disabled', false).css('opacity', '1');
                            return;
                        }

                        resolveAccessToken(settings)
                            .then(function(token) {
                                var headers = buildAjaxHeaders(token);
                                if (!headers.Authorization) {
                                    $resultDiv.html(
                                        '<b style="color:red;">Não foi possível obter sessão. Verifique e-mail e senha Coach Pro.</b>',
                                    );
                                    return;
                                }

                                var idempotencyKey = 'kommo:' + leadId + ':' + new Date().toISOString();
                                var leadName = parseLeadName();

                                $.ajax({
                                    url: webhookUrl,
                                    method: 'POST',
                                    contentType: 'application/json',
                                    headers: headers,
                                    timeout: 45000,
                                    data: JSON.stringify({
                                        lead_id: leadId,
                                        historico_bruto: historico_texto,
                                        idempotency_key: idempotencyKey,
                                        lead_name: leadName,
                                    }),
                                    success: function(res) {
                                        try {
                                            var data = typeof res === 'string' ? JSON.parse(res) : res;

                                            if (
                                                data.perfil_disc ||
                                                (data.output &&
                                                    typeof data.output === 'object' &&
                                                    data.output.perfil_disc)
                                            ) {
                                                var output = data.perfil_disc ? data : data.output || {};
                                                var bant = output.bant || {};
                                                var perfil = escapeHtml(output.perfil_disc || 'N/A');
                                                var budget = escapeHtml(
                                                    bant.budget != null ? bant.budget : 'N/A',
                                                );
                                                var authority = escapeHtml(
                                                    bant.authority != null ? bant.authority : 'N/A',
                                                );
                                                var need = escapeHtml(bant.need != null ? bant.need : 'N/A');
                                                var timeline = escapeHtml(
                                                    bant.timeline != null ? bant.timeline : 'N/A',
                                                );
                                                var dorReal = escapeHtml(output.dor_real || 'N/A');
                                                var erros = escapeHtml(
                                                    output.erros_conversao || 'Nenhum identificado.',
                                                );
                                                var proxima = escapeHtml(
                                                    output.proxima_acao || 'Avance a negociação.',
                                                );

                                                var persistHint = '';
                                                if (data.analysis_saved === false && data.persistence_error) {
                                                    persistHint =
                                                        '<div style="margin-bottom:8px;padding:8px;border:1px solid #feb2b2;background:#fff5f5;border-radius:4px;font-size:11px;color:#c53030;">App: ' +
                                                        escapeHtml(data.persistence_error) +
                                                        '</div>';
                                                } else if (data.analysis_saved) {
                                                    persistHint =
                                                        '<div style="margin-bottom:8px;padding:8px;border:1px solid #9ae6b4;background:#f0fff4;border-radius:4px;font-size:11px;color:#276749;">Análise sincronizada com o histórico no app Coach Pro.</div>';
                                                }

                                                var html =
                                                    persistHint +
                                                    '<div style="margin-top:10px;">' +
                                                    '<div style="background:#f4f7f9; border-radius:4px; padding:8px; margin-bottom:8px; border-left:3px solid #00aeef;">' +
                                                    '<small style="text-transform:uppercase; color:#666; font-weight:bold; font-size:10px;">Perfil DISC</small><br>' +
                                                    '<b>' +
                                                    perfil +
                                                    '</b></div>' +
                                                    '<div style="display:grid; grid-template-columns: 1fr 1fr; gap:5px; margin-bottom:8px;">' +
                                                    '<div style="background:#f0f7ff; padding:5px; border-radius:4px; font-size:11px;"><b>Budget:</b> ' +
                                                    budget +
                                                    '</div>' +
                                                    '<div style="background:#f0f7ff; padding:5px; border-radius:4px; font-size:11px;"><b>Authority:</b> ' +
                                                    authority +
                                                    '</div>' +
                                                    '<div style="background:#f0f7ff; padding:5px; border-radius:4px; font-size:11px;"><b>Need:</b> ' +
                                                    need +
                                                    '</div>' +
                                                    '<div style="background:#f0f7ff; padding:5px; border-radius:4px; font-size:11px;"><b>Timeline:</b> ' +
                                                    timeline +
                                                    '</div>' +
                                                    '</div>' +
                                                    '<div style="margin-bottom:8px; font-size:12px;"><b>Dor Real:</b><br>' +
                                                    dorReal +
                                                    '</div>' +
                                                    '<div style="background:#fff0f5; padding:8px; border-radius:4px; margin-bottom:8px; border:1px solid #ffccd5; font-size:12px;">' +
                                                    '<b style="color:#e00064;">Erros de Conversão:</b><br> ' +
                                                    erros +
                                                    '</div>' +
                                                    '<div style="background:#e6fffa; padding:10px; border-radius:4px; border:1px solid #b2f5ea; font-size:12px;">' +
                                                    '<b style="color:#2c7a7b;">Próxima Ação:</b><br>' +
                                                    proxima +
                                                    '</div>' +
                                                    '</div>';
                                                $resultDiv.html(html);
                                                if (data.fallback_used) {
                                                    $resultDiv.prepend(
                                                        '<div style="margin-bottom:8px;padding:8px;border:1px solid #f6ad55;background:#fffaf0;border-radius:4px;font-size:11px;color:#9c4221;">' +
                                                            'Análise retornada em modo fallback (alta demanda temporária da IA).' +
                                                            '</div>',
                                                    );
                                                }
                                            } else {
                                                var raw =
                                                    data.output != null
                                                        ? data.output
                                                        : data.text != null
                                                          ? data.text
                                                          : typeof res === 'string'
                                                            ? res
                                                            : JSON.stringify(res);
                                                var fallbackText = escapeHtml(
                                                    typeof raw === 'object' ? JSON.stringify(raw) : raw,
                                                );
                                                $resultDiv.html(
                                                    '<div style="margin-top:10px; font-size: 13px; white-space: pre-wrap; word-break: break-word;">' +
                                                        fallbackText +
                                                        '</div>',
                                                );
                                                if (data.fallback_used) {
                                                    $resultDiv.prepend(
                                                        '<div style="margin-bottom:8px;padding:8px;border:1px solid #f6ad55;background:#fffaf0;border-radius:4px;font-size:11px;color:#9c4221;">' +
                                                            'Análise retornada em modo fallback (alta demanda temporária da IA).' +
                                                            '</div>',
                                                    );
                                                }
                                            }
                                        } catch (e) {
                                            var safe = typeof res === 'string' ? res : JSON.stringify(res);
                                            $resultDiv.html(
                                                '<div style="margin-top:10px; font-size: 13px; white-space: pre-wrap; word-break: break-word;">' +
                                                    escapeHtml(safe) +
                                                    '</div>',
                                            );
                                        }
                                    },
                                    error: function(xhr, status) {
                                        if (status === 'timeout') {
                                            $resultDiv.html(
                                                '<b style="color:orange;">A análise demorou além do limite do widget. Tente novamente.</b>',
                                            );
                                            return;
                                        }

                                        var msg =
                                            'Erro ao chamar o Coach Pro API. Verifique URL, CORS e autenticação.';
                                        if (xhr && xhr.responseJSON && xhr.responseJSON.error) {
                                            msg +=
                                                '<br><small>' +
                                                escapeHtml(xhr.responseJSON.error) +
                                                '</small>';
                                        }
                                        $resultDiv.html('<b style="color:red;">' + msg + '</b>');
                                    },
                                    complete: function() {
                                        $btn.text('REANALISAR').prop('disabled', false).css('opacity', '1');
                                    },
                                });
                            })
                            .catch(function(err) {
                                var m =
                                    err && err.message
                                        ? err.message
                                        : 'Erro ao autenticar no Coach Pro.';
                                $resultDiv.html(
                                    '<b style="color:red;">Login: ' + escapeHtml(m) + '</b>',
                                );
                                $btn.text('ANALISAR AGORA').prop('disabled', false).css('opacity', '1');
                            });
                    });
                return true;
            },
            settings: function() {
                return true;
            },
            onSave: function() {
                return true;
            },
            destroy: function() {
                $(document).off('click' + EVT_NS, '#wt-btn-analyze');
                $(document).off('click' + EVT_NS, '#wt-copy-incoming');
                return true;
            },
        };
        return this;
    };
    return CustomWidget;
});
