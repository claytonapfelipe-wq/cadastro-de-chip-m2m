# Primeira versão — etapas 3 a 6
- [x] Confirmar HEAD e ponto de retorno: 59e2e67 (etapa 2); não publicar.
- [x] Implementar banco, operações atômicas e histórico imutável de chips.
- [x] Implementar tela, filtros, formulários, transições e histórico individual.
- [x] Testar regras, banco real, concorrência e regressões; conferir bloqueio de acesso desktop/mobile.
- [x] Verificar variáveis versionadas sem revelar valores; documentar entrega.
- [ ] Conferir visualmente a tela autenticada de chips desktop/mobile: bloqueado pela indisponibilidade da sessão no Supabase externo; não solicitar credenciais.
- [x] Etapa 4: clientes, CPF/CNPJ, veículos por vínculo, transferências e histórico; 29 testes locais e SQL ETAPA4_OK com rollback (retorno c1747e0).
- [x] Etapa 5: conferências, 72 horas em dias úteis, feriados anuais editáveis por admin; 35 testes locais e SQL ETAPA5_OK com rollback (retorno 3c78ffe).
- [x] Etapa 6: implementação recuperada no commit ef793bd; 58 testes locais, typecheck/build e proteção de rota desktop/mobile aprovados.
- [x] Atualizar dependências apontadas pelo scanner; nova verificação sem vulnerabilidades conhecidas.
- [x] Repetir ETAPA6_OK no banco correto com rollback, consultar advisors e remover a fixture etapa3sql_%; administrador ativo preservado e nenhum dado temporário restante.
- [ ] Verificar visualmente importação/exportação autenticadas: bloqueado pela indisponibilidade de sessão; não solicitar credenciais.
- [x] Banco correto confirmado pelo proprietário: `zebkdaihkkcjikndaduo`; conexão e 20 migrations originais verificadas, sem criar outro banco. Migração 21 revoga chamada pública da rotina interna de RLS.
- [x] Relatar primeira versão e limitações sem publicar.
# Fase 2B — agenda privada (base 7e9e779 preservada)
- [ ] Preparar SQL aditivo offline e testes locais de dono, RLS, bypass, concorrência e histórico imutável.
- [ ] Reutilizar formulário 2A para editar/reagendar pendentes e mostrar histórico privado de todos os estados.
- [ ] Executar testes, build e typecheck; salvar commit sem publicar ou executar SQL externo.
- [ ] Aplicação da migração e validação no Supabase externo: a cargo do proprietário.
