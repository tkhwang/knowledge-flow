[English](README.md) | **한국어**

<p align="center">
  <img src="./assets/readme/workflow.ko.svg" width="100%" alt="todo는 Todoist에서 Obsidian 노트로, paper는 Obsidian 노트와 PDF로 이어지고 PDF는 Calibre와 Notability에서 활용하는 흐름">
</p>

# Knowledge Flow

## TL;DR

**링크를 한 번 담아두면 읽고 정리할 곳까지 보내 주는 개인 지식 workflow입니다.** 지금은 Todoist Inbox의 링크를 가져오는 Obsidian 플러그인으로 동작합니다.

- **todo** (영상, 블로그 글, GitHub 저장소 링크): Todoist → Obsidian 노트
- **paper** (논문 링크): Todoist → Obsidian 노트 + PDF 다운로드 → Calibre, Notability

폰이나 Mac에서 링크를 Todoist로 공유하면, Obsidian이 열려 있을 때 링크마다 노트를 하나씩 만들고 제목, 저자, 종류를 채웁니다. 링크가 없는 할 일은 가져오지 않습니다.

Todoist는 읽기만 합니다. 작업을 완료 처리하거나 수정, 삭제하지 않습니다.

## 설치

Obsidian 1.11.4 이상(데스크톱)과 [pnpm](https://pnpm.io)이 필요합니다.

```sh
git clone https://github.com/tkhwang/knowledge-flow.git
cd knowledge-flow
pnpm install
pnpm local <vault 경로>
```

1. Obsidian의 설정 → 커뮤니티 플러그인에서 **Knowledge Flow**를 켭니다.
2. 플러그인 설정에서 Todoist API 토큰을 선택하거나 추가합니다. 토큰은 Todoist의 Settings → Integrations → Developer에 있습니다.
3. Todoist Inbox에 링크를 하나 담고 명령 **Knowledge Flow: Import now**를 실행합니다.

이후에는 Obsidian을 열 때 한 번, 그다음부터 5분마다 자동으로 가져옵니다. 동기화하는 vault라면 노트가 중복되지 않도록 컴퓨터 한 대에서만 켜세요.

### Todoist Inbox에서 옮겨오기

이 플러그인의 예전 이름은 Todoist Inbox(`todoist-inbox`)입니다. ID가 바뀌어 Obsidian에서는 별개의 플러그인으로 보입니다.

1. **Todoist Inbox**를 끕니다.
2. `pnpm local <vault 경로>`를 실행합니다. 설정과 가져오기 기록을 복사하므로 같은 작업을 다시 가져오지 않습니다.
3. Obsidian을 다시 불러오고 **Knowledge Flow**를 켭니다. 단축키는 다시 지정해야 합니다.

## 어떤 노트가 만들어지나

| 링크 | `kind` | 자동으로 채우는 내용 |
|---|---|---|
| arXiv 등 논문 | `paper` | 제목, 저자. PDF도 저장 |
| YouTube 등 영상 | `video` | 제목, 채널 이름 |
| GitHub 저장소 | `repo` | `owner/name`, 저장소 설명 |
| 그 밖의 페이지 | `article` | 제목, 저자(페이지에 있을 때) |

- **Inbox만 읽습니다.** 다른 프로젝트와 링크 없는 작업은 무시합니다. 가져오기 전에 완료하거나 Inbox 밖으로 옮긴 작업도 가져오지 않습니다.
- **한 번만 만듭니다.** 기존 노트를 덮어쓰지 않습니다. 노트를 옮기거나 이름을 바꾸거나 삭제해도 다시 만들지 않으며, 이미 vault에 있는 링크(`url` 속성)는 건너뜁니다.
- **메모를 보존합니다.** 작업에 적은 글은 노트의 `## Todoist memo`에 남습니다. 링크가 여러 개면 첫 번째가 노트가 되고 나머지는 메모에 들어갑니다.
- **실패하면 다시 시도합니다.** 페이지에 일시적으로 접속할 수 없으면 다음에 다시 시도합니다. 세 번 실패하면 작업에 적힌 글을 제목으로 삼아 노트를 만듭니다.

## 논문 PDF

새 논문의 PDF는 기본으로 Dropbox의 `Papers` 폴더에 저장됩니다. 설정에서 iCloud Drive, Google Drive, 다른 폴더로 바꾸거나 끌 수 있습니다. 위치를 바꿔도 이미 저장한 PDF는 옮기지 않습니다. 클라우드 폴더는 macOS에서만 자동으로 찾습니다.

- **지원하는 링크**: arXiv, `.pdf`로 끝나는 링크, `citation_pdf_url` 태그로 PDF를 알려주는 페이지. 무료 PDF가 없는 논문도 노트는 만듭니다.
- **이전에 가져온 논문**: PDF 위치를 설정한 뒤에 가져온 논문만 자동으로 저장합니다. 이전 논문은 노트를 열고 **Knowledge Flow: Save the paper of the current note**를 실행하세요.
- **Calibre**: **Add to Calibre**를 켜면 저장한 PDF를 제목, 저자, `paper` 태그와 함께 Calibre 서재에 추가합니다. Calibre가 열려 있으면 닫힐 때까지 기다립니다.
- **Notability** (macOS 전용): **Open in Notability**를 켜면 저장한 PDF를 Notability에서 한 번 엽니다. 이때 Notability가 앞으로 나오며, 가져오기 확인을 물으면 직접 마무리하세요. 플러그인은 가져오기가 끝났는지 알 수 없습니다. 다시 열려면 **Save the paper of the current note**를 실행하세요.

## 설정

| 설정 | 기본값 |
|---|---|
| Todoist API token | 없음 |
| Note folder | `+` |
| Template | 없음(내장 템플릿 사용) |
| Import automatically | 켜짐 |
| Interval in minutes | 5 |
| PDF location | Dropbox |
| PDF folder | `Papers`(PDF location 안의 폴더) |
| Add to Calibre | 꺼짐 |
| Path to calibredb | `/Applications/calibre.app/Contents/MacOS/calibredb` |
| Open in Notability | 꺼짐 |

템플릿에는 `{{title}}`, `{{date}}`, `{{time}}`과 `{{date:YYYY-MM-DD}}` 같은 형식을 쓸 수 있습니다. `author`, `url`, `kind`, `todoist_id` 속성은 자동으로 채우고, 템플릿에 없으면 추가합니다.

## 네트워크와 개인정보

- API 토큰은 vault가 아니라 Obsidian의 비밀 저장소에 보관하며, Todoist에만 보냅니다.
- 플러그인은 Todoist API와 담아둔 링크에 접속합니다. arXiv는 arXiv API로, YouTube는 oEmbed로 정보를 읽습니다.
- PDF 저장을 끄지 않았다면 논문의 PDF도 내려받습니다.

<details>
<summary><b>개발</b></summary>

```sh
pnpm dev            # 변경할 때마다 다시 빌드
pnpm test
pnpm build          # 타입 검사와 프로덕션 번들
pnpm local          # 빌드해서 ./test-vault에 설치(처음 실행하면 생성)
pnpm local --reset  # 가져온 노트도 지워 같은 작업을 다시 가져오게 함
```

처음에는 Obsidian에서 "Open folder as vault"로 `test-vault`를 열고, 플러그인을 신뢰한 뒤 설정에 API 토큰을 넣습니다. 이후 다시 빌드할 때마다 "Reload app without saving" 명령을 실행하세요. `test-vault`는 git에서 제외됩니다.

링크는 source로 들어와 sink로 나갑니다.

```
src/
  sources/   # 입력: todoist
  sinks/     # 출력: obsidian, calibre, notability
  *.ts       # 그 사이의 처리: 링크, 메타데이터, 노트, 논문 대기열
```

입력을 추가하려면 `Source`를, PDF를 받을 앱을 추가하려면 `PaperSink`를 구현하고 `main.ts`와 `settings.ts`에서 연결합니다. 나중에 Obsidian 밖에서도 실행할 수 있도록 `obsidian`은 이 두 파일과 `sinks/obsidian.ts`에서만 import합니다.

</details>

## 라이선스

[MIT](LICENSE)
