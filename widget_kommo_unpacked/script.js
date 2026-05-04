define(['jquery', 'underscore', 'twigjs'], function($, _, Twig) {
    var EVT_NS = '.coachprowidget';
    var SESSION_KEY = 'coachpro_kommo_auth_v4';
    var BRIDGE_MSG_TYPE = 'COACHPRO_KOMMO_WIDGET_AUTH';

    /** Endpoint fixo de análise (não configurável no Kommo). */
    var COACHPRO_APP_ORIGIN = 'https://app.coachpro.ia.br';
    var ANALYZE_URL = COACHPRO_APP_ORIGIN + '/api/kommo/widget/analyze';
    var BRIDGE_PATH = '/kommo-widget-bridge';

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

    var readAuthSession = function() {
        try {
            var raw = localStorage.getItem(SESSION_KEY);
            if (!raw) {
                return null;
            }
            var o = JSON.parse(raw);
            if (!o || !o.access_token) {
                return null;
            }
            var exp = Number(o.expires_at) || 0;
            if (exp && Date.now() / 1000 > exp - 60) {
                return null;
            }
            return o;
        } catch (e) {
            return null;
        }
    };

    var saveAuthSession = function(payload) {
        var exp = Number(payload.expires_at) || 0;
        localStorage.setItem(
            SESSION_KEY,
            JSON.stringify({
                access_token: payload.access_token,
                refresh_token: payload.refresh_token || '',
                expires_at: exp,
                user_id: trimStr(payload.user_id),
                user_email: trimStr(payload.user_email),
                captured_at: new Date().toISOString(),
            }),
        );
    };

    /**
     * @param {string} [outerId] — se definido, adiciona id ao div exterior (para atualizar após auth em Configurações).
     */
    var formatAuthSummaryHtml = function(auth, outerId) {
        var idAttr = outerId ? ' id="' + outerId + '"' : '';
        if (!auth) {
            return (
                '<div' +
                idAttr +
                ' style="padding:10px;border:1px dashed #ccc;border-radius:6px;background:#fafafa;font-size:11px;color:#555;">' +
                '<b>Coach Pro:</b> não autenticado. Em <b>Integrações → Coach Pro → Editar</b>, use “Entrar na Coach Pro”.' +
                '</div>'
            );
        }
        var email = escapeHtml(auth.user_email || '—');
        var uid = escapeHtml(auth.user_id || '—');
        var expTs = Number(auth.expires_at) || 0;
        var expLabel = expTs
            ? escapeHtml(new Date(expTs * 1000).toLocaleString())
            : '—';
        var cap = escapeHtml(auth.captured_at || '');
        return (
            '<div' +
            idAttr +
            ' style="padding:10px;border:1px solid #c6f6d5;border-radius:6px;background:#f0fff4;font-size:11px;color:#22543d;line-height:1.45;">' +
            '<div style="font-weight:bold;margin-bottom:6px;color:#276749;">Sessão Coach Pro (popup)</div>' +
            '<div><b>E-mail:</b> ' +
            email +
            '</div>' +
            '<div><b>User ID:</b> <code style="font-size:10px;">' +
            uid +
            '</code></div>' +
            '<div><b>Token expira:</b> ' +
            expLabel +
            '</div>' +
            '<div><b>Capturado em:</b> ' +
            cap +
            '</div>' +
            '<div style="margin-top:8px;font-size:10px;color:#4a5568;">Endpoint de análise (fixo): <code>' +
            escapeHtml(ANALYZE_URL) +
            '</code></div>' +
            '</div>'
        );
    };

    var coachProBridgeUrl = function() {
        var origin =
            typeof window !== 'undefined' && window.location && window.location.origin
                ? window.location.origin
                : '';
        return (
            COACHPRO_APP_ORIGIN +
            BRIDGE_PATH +
            '?origin=' +
            encodeURIComponent(origin || '*')
        );
    };

    var openCoachProAuthPopup = function() {
        var url = coachProBridgeUrl();
        var w = 520;
        var h = 640;
        var left = window.screenX + (window.outerWidth - w) / 2;
        var top = window.screenY + (window.outerHeight - h) / 2;
        window.open(
            url,
            'coachpro_kommo_oauth',
            'scrollbars=yes,resizable=yes,width=' +
                w +
                ',height=' +
                h +
                ',left=' +
                left +
                ',top=' +
                top,
        );
    };

    var handleBridgeMessage = function(ev) {
        try {
            var data = ev.data;
            if (!data || data.type !== BRIDGE_MSG_TYPE || !data.payload) {
                return;
            }
            var allowedOrigin = COACHPRO_APP_ORIGIN;
            if (ev.origin !== allowedOrigin) {
                return;
            }
            saveAuthSession(data.payload);
            try {
                $('input[name="coachpro_auth"]').val('ok').trigger('change');
            } catch (e2) {
                /* ignore */
            }
            $(document).trigger('coachpro:kommo-auth-updated');
        } catch (e) {
            /* ignore */
        }
    };

    if (typeof window !== 'undefined' && !window.__coachproKommoBridgeBound) {
        window.__coachproKommoBridgeBound = true;
        window.addEventListener('message', handleBridgeMessage);
    }

    var buildAjaxHeaders = function(bearerToken) {
        var headers = {};
        if (bearerToken && trimStr(bearerToken)) {
            headers.Authorization = 'Bearer ' + trimStr(bearerToken);
        }
        return headers;
    };

    var validateAuthConfigured = function(settings) {
        var inboundKommo = trimStr(settings.kommo_instance_webhook_url);
        if (!inboundKommo) {
            return 'Configure o webhook em Integrações → Coach Pro → Editar → campo Webhook Kommo CRM (Coach Pro → Ajustes → Conexões).';
        }
        var auth = readAuthSession();
        if (!auth || !auth.access_token) {
            return 'Autentique-se na Coach Pro em Integrações → Coach Pro → Editar (botão “Entrar na Coach Pro”).';
        }
        return null;
    };

    /**
     * HTML para o campo manifest tipo `custom` (div #_custom_content).
     * O webhook continua no campo `text` do manifest — não duplicar aqui.
     */
    var buildCoachProAuthCustomMarkup = function() {
        var auth = readAuthSession();
        return (
            '<div class="wt-coachpro-custom-settings" style="padding:12px;font-family:sans-serif;font-size:12px;color:#333;margin-bottom:12px;border:1px solid #e2e8f0;border-radius:8px;background:#fafafa;">' +
            '<div style="font-weight:bold;margin-bottom:10px;color:#00aeef;">Coach Pro — login</div>' +
            formatAuthSummaryHtml(auth, 'wt-settings-auth-summary') +
            '<button type="button" id="wt-settings-btn-kommo-auth" style="margin-top:10px;width:100%;padding:10px;background:#1a1a1a;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:bold;font-size:12px;">' +
            (auth ? 'Reautenticar na Coach Pro' : 'Entrar na Coach Pro') +
            '</button>' +
            '<p style="font-size:10px;color:#718096;margin-top:8px;line-height:1.35;">Abre ' +
            escapeHtml(COACHPRO_APP_ORIGIN) +
            ' em popup. Guarde também o webhook no campo seguinte.</p>' +
            '</div>'
        );
    };

    /** Kommo expõe #_custom_content apenas com campo `custom` + location `settings`. */
    var findCustomSettingsMountNode = function() {
        var $c = $('#_custom_content');
        if ($c.length) {
            return $c.first();
        }
        var $hidden = $('input[type="hidden"][name="coachpro_auth"]');
        if ($hidden.length) {
            var $row = $hidden.closest('.widget_settings_block, .widget-settings__field, .widget_settings');
            var $div = $row.find('#_custom_content');
            if ($div.length) {
                return $div.first();
            }
        }
        return $();
    };

    var mountCoachProSettingsAuthUi = function(self) {
        var $node = findCustomSettingsMountNode();
        if (!$node.length) {
            return false;
        }
        $node.html(buildCoachProAuthCustomMarkup());
        $(document)
            .off('click' + EVT_NS, '#wt-settings-btn-kommo-auth')
            .on('click' + EVT_NS, '#wt-settings-btn-kommo-auth', function() {
                openCoachProAuthPopup();
            });
        try {
            $('input[name="coachpro_auth"]').val('ok').trigger('change');
        } catch (e1) {
            /* ignore */
        }
        return true;
    };

    var scheduleMountCoachProSettings = function(self, maxAttempts) {
        var cap = maxAttempts != null ? maxAttempts : 35;
        var n = 0;
        var tick = function() {
            if (mountCoachProSettingsAuthUi(self)) {
                return;
            }
            n += 1;
            if (n < cap) {
                window.setTimeout(tick, 120);
            }
        };
        tick();
    };

    var CustomWidget = function() {
        var self = this;
        this.callbacks = {
            render: function() {
                self.render_template(
                    {
                        caption: { class_name: 'wt-widget-caption' },
                        body: '',
                        render:
                            '<div style="padding: 15px; background: #fff; border: 1px solid #e1e1e1; border-radius: 8px; font-family: sans-serif;">' +
                            '<h4 style="color: #00aeef; margin: 0 0 10px 0; display: flex; align-items: center;">Coach Pro AI</h4>' +
                            '<p style="font-size:11px;color:#718096;margin:0 0 10px 0;line-height:1.35;">Webhook e login ficam em <b>Integrações → Coach Pro → Editar</b>.</p>' +
                            '<div id="wt-analysis-result" style="font-size: 13px; color: #333; line-height: 1.4; margin-top:4px;">' +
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
                scheduleMountCoachProSettings(self, 40);

                $(document).on('coachpro:kommo-auth-updated' + EVT_NS, function() {
                    if (findCustomSettingsMountNode().length) {
                        mountCoachProSettingsAuthUi(self);
                    }
                });

                $(document)
                    .off('click' + EVT_NS, '#wt-btn-analyze')
                    .on('click' + EVT_NS, '#wt-btn-analyze', function() {
                        var $btn = $(this);
                        var $resultDiv = $('#wt-analysis-result');
                        var leadId = AMOCRM.data.current_card.id;
                        var settings = self.get_settings();
                        var webhookUrl = ANALYZE_URL;

                        var authErr = validateAuthConfigured(settings);
                        if (authErr) {
                            $resultDiv.html('<b style="color:red;">' + escapeHtml(authErr) + '</b>');
                            return;
                        }

                        var sessionRow = readAuthSession();
                        var token = sessionRow && sessionRow.access_token;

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

                        var headers = buildAjaxHeaders(token);
                        if (!headers.Authorization) {
                            $resultDiv.html(
                                '<b style="color:red;">Sessão inválida. Abra Integrações → Coach Pro → Editar e faça login.</b>',
                            );
                            $btn.text('ANALISAR AGORA').prop('disabled', false).css('opacity', '1');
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
                                user_id: sessionRow && sessionRow.user_id,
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
                    });
                return true;
            },
            settings: function() {
                scheduleMountCoachProSettings(self, 40);
                return true;
            },
            onSave: function() {
                return true;
            },
            destroy: function() {
                $(document).off('click' + EVT_NS, '#wt-btn-analyze');
                $(document).off('click' + EVT_NS, '#wt-settings-btn-kommo-auth');
                $(document).off('coachpro:kommo-auth-updated' + EVT_NS);
                return true;
            },
        };
        return this;
    };
    return CustomWidget;
});
