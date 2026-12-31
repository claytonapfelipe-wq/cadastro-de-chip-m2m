insert into cb_msg.models(name, kind, subject, body, active)
values ('Feliz Ano Novo • 2027', 'cliente', 'Feliz 2027! Uma mensagem da CarBlock',
'🎆 *Feliz Ano Novo, {{cliente_nome}}!*

Obrigado por confiar na CarBlock e seguir com a gente em 2026. 💙

Que 2027 traga saúde, boas notícias e muitos caminhos seguros para você e sua família!

✨ *Equipe CarBlock Rastreadores*', false)
on conflict (name) do nothing;
