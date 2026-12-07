# 0003. Camadas de controle: aviso no agente, barreira no sandbox e no CI

Status: aceito
Data: 2026-12-06

## Contexto
O agente edita arquivos e executa comandos no mesmo repositório que contém as regras que o limitam. Um hook `PreToolUse` enxerga o texto de um comando, não o que ele fará: `node script.mjs`, um teste ou um script do `package.json` podem escrever em qualquer arquivo sem que o caminho apareça na linha de comando. Uma lista de padrões proibidos, por melhor que seja, sempre terá um contorno.

Ao mesmo tempo, sem retorno imediato o agente só descobre a violação no CI, e gasta a sessão inteira no caminho errado.

## Decisão
Nós vamos atribuir a cada camada um papel diferente e não vamos exigir dela mais do que isso:

| Camada | Papel | Contornável pelo agente? |
|---|---|---|
| `AGENTS.md`, rules e skills | Explicar o que fazer | Sim: é texto |
| `.claude/hooks/` | Avisar cedo e parar o erro honesto | Sim, com esforço: só vê o texto do comando |
| `permissions` e `sandbox` em `.claude/settings.json` | Barrar leitura de segredo, escrita fora do projeto e rede | Comandos de shell: não, quando o sandbox está ativo (Linux, macOS, WSL2). Read e WebFetch: só `permissions` vale |
| CI, `CODEOWNERS` e branch protection | Barrar a entrada na `main` | Não sozinho: roda fora da máquina do agente, e mudar um gate exige aprovação do dono |

- Toda regra que importa precisa existir na última camada. O hook é a cópia rápida dela, e usa o mesmo código (`.claude/hooks/lib/`), para que os dois nunca discordem.
- O script que compara asserções vem da base do PR. O resto do CI, não: em `pull_request`, o YAML do workflow, o `package.json` e as configs são os do próprio PR, e um PR que os afrouxe roda afrouxado. Quem barra isso é o `CODEOWNERS` com revisão obrigatória. Nós não vamos usar `pull_request_target` para contornar: ele daria segredos e token de escrita a código do PR.
- O guard nega quando não consegue interpretar um comando ou quando ele próprio falha.
- Arquivos que definem gates pedem confirmação humana em vez de serem negados: mudá-los às vezes é legítimo.
- Nós não vamos tentar analisar o que um script faz antes de executá-lo: o resultado seria caro e ainda incompleto.
- Reavaliar se o Claude Code passar a oferecer sandbox no Windows nativo ou um controle de escrita por caminho que valha também para subprocessos.

## Consequências
- **Positivas:** um contorno do hook não compromete a `main`; falso positivo no hook custa uma confirmação, não uma entrega.
- **Negativas:** no Windows nativo só restam o hook e o CI, então conteúdo não confiável exige WSL2 ou Dev Container. Sem branch protection ativa, a última camada não existe. No Dev Container o sandbox interno roda no modo enfraquecido (`enableWeakerNestedSandbox`), porque o próprio container é a fronteira.
- **Neutras / a monitorar:** cada escape vira uma linha em `docs/harness-log.md` com a camada que o pegou.
