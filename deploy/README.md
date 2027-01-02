# 배포

1시간마다 GitHub Actions(`deploy`)가 dev의 최신 코드로 이미지를 만들어 ECR에 올리고, EC2에서 `deploy.sh`를 실행합니다.
새 버전이 켜지지 않으면 이전 버전으로 되돌립니다.
새로 머지된 것이 없거나 이미 시도한 커밋이면 건너뜁니다. 예약 실행은 GitHub 사정으로 늦거나 빠질 수 있습니다.
**바로 배포하거나 실패한 배포를 다시 하려면** Actions → `deploy` → **Run workflow**(dev)를 누릅니다.

| 파일 | 하는 일 |
| --- | --- |
| `compose.yaml` | 서버에서 켜는 것: Caddy(HTTPS), 프론트, 백엔드, 강아지 사진을 읽고 3D를 만드는 서버 |
| `Caddyfile` | 주소 나누기. `/api/*`는 백엔드, `/api/dog-look`과 `/api/dog-maker`는 로그인한 사람만 3D 강아지 서버로, 나머지는 프론트 |
| `deploy.sh` | 비밀 값 받기 → 이미지 받기 → DB 반영 → 켜기 → 실패하면 되돌리기 |

## 서버 사양

| 구분 | 사양 | 맡은 일 |
| --- | --- | --- |
| EC2 `purrfect-fit` | `t3.xlarge` (vCPU 4개, 메모리 16GB, 디스크 50GB) | 화면, API, 3D 강아지, 3D 옷 |
| RDS | `db.t4g.micro` (vCPU 2개, 메모리 1GB) | PostgreSQL 17 |
| GPU 서버 (선택) | `g6.2xlarge` (디스크 100GB) | 켜져 있으면 3D 강아지를 대신 만듦 |

사양을 바꾸면 이 표도 고칩니다.

## 처음 한 번 할 일 (AWS 콘솔)

지역은 모두 **서울(ap-northeast-2)** 입니다.
아래 `계정번호`는 콘솔 오른쪽 위 계정 이름을 누르면 나오는 숫자 12자리, `인스턴스ID`는 `i-`로 시작하는 EC2 번호입니다.

### 0. 먼저 있어야 하는 것

- RDS PostgreSQL 17, 고정 IP, 도메인. 도메인의 A 레코드는 고정 IP로 둡니다
- EC2 `purrfect-fit`: **t3.xlarge(메모리 16GB) 이상**, x86, Amazon Linux 2023, 디스크 50GB. 3D 강아지 서버가 메모리를 최대 6GB까지 씁니다
  - Docker 25 이상, Compose 2.30 이상. `sudo docker version`, `sudo docker compose version`으로 확인합니다
  - 메타데이터 응답 홉 제한 **2**. 1이면 컨테이너가 S3에 로그인하지 못합니다
  - 보안 그룹은 80, 443만 엽니다
- EC2 역할 `purrfect-fit-server`
  - 관리형 정책 `AmazonSSMManagedInstanceCore`, `AmazonEC2ContainerRegistryReadOnly`
  - 인라인 정책은 아래와 같습니다. Parameter Store는 기본 키(`aws/ssm`)로 저장합니다. 다른 키를 쓰면 `kms:Decrypt`도 필요합니다

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::purrfect-fit-images-2233/*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::purrfect-fit-images-2233",
      "Condition": { "StringLike": { "s3:prefix": "dogs/*" } }
    },
    {
      "Effect": "Allow",
      "Action": ["ssm:GetParameter", "ssm:GetParameters", "ssm:GetParametersByPath"],
      "Resource": [
        "arn:aws:ssm:ap-northeast-2:계정번호:parameter/purrfect-fit",
        "arn:aws:ssm:ap-northeast-2:계정번호:parameter/purrfect-fit/*"
      ]
    }
  ]
}
```

### 1. ECR 저장소

1. ECR → **Private repositories** → **Create repository**
2. 이름 `purrfect-fit`, 태그는 **Mutable** → **Create**
3. 저장소 선택 → **Actions** → **Lifecycle policies** → **Create rule** → Image status **Any**, Match criteria **Image count** `30`, Rule action **Expire** → **Save**

### 2. GitHub 로그인 연결

IAM → **Identity providers** → **Add provider** → **OpenID Connect**

- Provider URL: `https://token.actions.githubusercontent.com`
- Audience: `sts.amazonaws.com`

### 3. 배포용 역할

1. IAM → **Roles** → **Create role** → **Custom trust policy**에 아래를 붙여 넣고 `계정번호`를 바꿉니다. `sub` 값은 그대로 둡니다. 2026년 7월 15일 뒤에 만든 저장소는 이름 뒤에 `@번호`가 붙는 형식이 기본이고, `gh api repos/jungle-2233/purrfect-fit/actions/oidc/customization/sub`로 확인할 수 있습니다.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": {
        "Federated": "arn:aws:iam::계정번호:oidc-provider/token.actions.githubusercontent.com"
      },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          "token.actions.githubusercontent.com:sub": "repo:jungle-2233@372610698/purrfect-fit@1508218829:ref:refs/heads/dev"
        }
      }
    }
  ]
}
```

2. 권한은 고르지 않고 넘어가 이름을 `purrfect-fit-deploy`로 만듭니다.
3. 만든 역할 → **Permissions** → **Add permissions** → **Create inline policy** → **JSON**에 아래를 넣습니다 (`계정번호`, `인스턴스ID` 바꾸기).

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "ecr:GetAuthorizationToken", "Resource": "*" },
    {
      "Effect": "Allow",
      "Action": [
        "ecr:BatchCheckLayerAvailability",
        "ecr:BatchGetImage",
        "ecr:CompleteLayerUpload",
        "ecr:InitiateLayerUpload",
        "ecr:PutImage",
        "ecr:UploadLayerPart"
      ],
      "Resource": "arn:aws:ecr:ap-northeast-2:계정번호:repository/purrfect-fit"
    },
    {
      "Effect": "Allow",
      "Action": "ssm:SendCommand",
      "Resource": [
        "arn:aws:ssm:ap-northeast-2:*:document/AWS-RunShellScript",
        "arn:aws:ec2:ap-northeast-2:계정번호:instance/인스턴스ID"
      ]
    },
    { "Effect": "Allow", "Action": "ssm:GetCommandInvocation", "Resource": "*" }
  ]
}
```

### 4. Parameter Store

Systems Manager → **Parameter Store**에 넣습니다. 이름의 마지막 부분이 백엔드 환경 변수 이름이 됩니다.

| 이름 | 종류 | 값 |
| --- | --- | --- |
| `/purrfect-fit/DATABASE_URL` | SecureString | `postgresql+psycopg://purrfect:암호@RDS주소:5432/purrfect?sslmode=require` |
| `/purrfect-fit/JWT_SECRET_KEY` | SecureString | `openssl rand -hex 32`로 만든 값 |
| `/purrfect-fit/DOMAIN` | String | `https://`를 뺀 사이트 주소. 도메인의 A 레코드는 고정 IP로 둡니다 |
| `/purrfect-fit/IMAGE_BASE_URL` | String | (선택) CloudFront 주소. 넣기 전에는 상품 사진이 안 보입니다 |
| `/purrfect-fit/ADMIN_USER_IDS` | String | (선택) 신고를 확인할 관리자의 회원 번호. `["회원번호1","회원번호2"]`. 없으면 아무도 관리자 화면에 못 들어갑니다 |
| `/purrfect-fit/OPENAI_API_KEY` 등 | SecureString | (선택) AI 기능 값. 이름은 `backend/.env.example` |

값을 바꾸면 다음 배포 때 반영됩니다. 바로 반영하려면 Actions → `deploy` → **Run workflow**(dev)를 누릅니다.

### 5. GitHub 변수

저장소 Settings → Secrets and variables → Actions → **Variables**에 넣습니다. 첫 번째 값이 없으면 배포를 건너뜁니다.

- `AWS_DEPLOY_ROLE_ARN`: `arn:aws:iam::계정번호:role/purrfect-fit-deploy`
- `EC2_INSTANCE_ID`: `인스턴스ID`

## 만든 3D 강아지를 S3에 두기

3D 강아지 서버는 만든 파일을 자기 디스크(`dogs` 볼륨)와 S3의 `dogs/`에 함께 둡니다. 전에 만든 파일은 새 버전이 켜지면 저절로 S3로 복사하고, 디스크의 파일은 지우지 않습니다.

1. EC2 역할 `purrfect-fit-server`에 `dogs/`를 읽고(`s3:GetObject`) 쓰는(`s3:PutObject`) 권한과 목록 보기(`s3:ListBucket`) 권한을 넣습니다. 위 인라인 정책에 들어 있습니다. 목록 보기가 없어도 돌아가지만, 없는 파일과 권한 없음이 로그에서 똑같이 403으로 보입니다.
2. S3 → `purrfect-fit-images-2233` → **Management** → **Create lifecycle rule**
   - 이름 `delete-old-dogs`, **Limit the scope**를 고르고 Prefix에 `dogs/`. 비워 두면 상품 사진까지 지워집니다
   - **Expire current versions of objects** `90`일
   - 버킷 버전 관리(Versioning)를 켰으면 **Permanently delete noncurrent versions of objects** `1`일도 넣습니다. 안 넣으면 지운 파일이 남아 요금이 계속 나옵니다
   - 명령어(`put-bucket-lifecycle-configuration`)로 넣으면 이미 있던 규칙이 모두 지워지므로 콘솔에서 더합니다
3. `dogs/`는 CloudFront에 연결하지 않습니다.
4. 배포한 뒤 다 옮겨졌는지 서버에서 확인합니다. 디스크와 S3의 파일을 하나씩 내용까지 견주고, 아무것도 바꾸지 않습니다.

```bash
sudo docker exec purrfect-fit-server-dog-maker-1 python -m dog_maker.store
sudo docker logs purrfect-fit-server-dog-maker-1 2>&1 | grep S3
```

**"모두 옮겨졌습니다"가 나오기 전에는 `dogs` 볼륨을 지우거나, 3D 강아지 서버를 다른 서버로 옮긴 뒤 이 서버를 끄지 않습니다.** 디스크에만 있는 강아지가 안 보이게 됩니다.

강아지를 보면 하루에 한 번 저장 날짜를 새로 고치므로, 90일 동안 아무도 안 본 강아지만 지워집니다. 지워진 강아지는 화면을 열면 다시 만듭니다.

## 3D 강아지를 GPU 서버에서 만들기

GPU 서버가 켜져 있으면 3D 강아지를 거기서 만들고, 꺼져 있거나 답이 없으면 지금 서버가 만듭니다. 사용자는 어느 쪽인지 모릅니다.
화면은 늘 지금 서버하고만 말하고, 지금 서버가 GPU 서버에 맡깁니다. 만드는 중에 GPU 서버가 꺼지면 약 10초 안에 알아채고 지금 서버가 처음부터 다시 만듭니다.
`/purrfect-fit/DOG_GPU_URL`을 넣기 전에는 아무것도 바뀌지 않습니다.

**위의 "모두 옮겨졌습니다"를 확인한 다음에 합니다.**

1. EC2 → **Launch instance**
   - AMI: `Deep Learning Base OSS Nvidia Driver GPU AMI (Amazon Linux 2023)`. NVIDIA 드라이버 580 이상이 필요합니다
   - 종류 `g6.2xlarge`, 디스크 gp3 100GB, 지금 서버와 같은 VPC. 가용 영역은 달라도 됩니다
   - 공인 IP는 켭니다. S3, GitHub, 모델을 받으러 밖으로 나가는 데 씁니다
   - Advanced details → 메타데이터 응답 홉 제한 `2`
2. 보안 그룹을 새로 만듭니다. 인바운드는 **TCP 8200 하나, Source는 지금 서버의 보안 그룹**(`sg-`로 시작)입니다. `0.0.0.0/0`은 넣지 않습니다. 이 서버에는 로그인 확인이 없습니다. 접속은 Session Manager로 합니다
3. 역할(IAM role): `AmazonSSMManagedInstanceCore`와, S3 `purrfect-fit-images-2233`의 `dogs/*`에 `s3:GetObject`, `s3:PutObject`, 버킷에 `s3:ListBucket`(prefix `dogs/*`). DB와 Parameter Store 권한은 필요 없습니다
4. Session Manager로 들어가 한 번 실행합니다. 처음에는 약 6GB를 받습니다

```bash
sudo dnf install -y -q git
sudo git clone -q --depth 1 --filter=blob:none --sparse -b dev https://github.com/jungle-2233/purrfect-fit /opt/dog-gpu/repo
sudo git -C /opt/dog-gpu/repo sparse-checkout set tools/dog-model
sudo /opt/dog-gpu/repo/tools/dog-model/gpu/setup.sh 사이트주소
curl -s localhost:8200/health
```

5. `"isReady":true`, `"device":"cuda"`가 나오면(모델을 받느라 몇 분) 시간과 모습을 잽니다. 시험 사진 `photos.zip`을 S3의 `dogs/test/`에 올리고 아래를 실행하면 `dogs/test/result.zip`이 생깁니다. 이때까지 사이트는 GPU 서버를 쓰지 않습니다. 끝나면 `dogs/test/`를 지웁니다

```bash
sudo /opt/dog-gpu/repo/tools/dog-model/gpu/test.sh
sudo /opt/dog-gpu/repo/tools/dog-model/gpu/test.sh crowd # 여러 명이 동시에 저장할 때의 시간. 약 10분, dogs/test/result-crowd.zip
```

재는 동안에는 GPU 서버의 3D 서버를 잠깐 끄고, 끝나면 저절로 다시 켭니다.

6. 괜찮으면 Parameter Store에 `/purrfect-fit/DOG_GPU_URL`(String) = `http://GPU서버의사설IP:8200`을 넣고 Actions → `deploy` → **Run workflow**(dev)를 누릅니다. 사설 IP는 껐다 켜도 그대로입니다
7. `https://사이트주소/api/dog-maker/health`에서 `"isGpuServerUsed":true`면 쓰고 있는 것입니다

- **켜고 끄기:** EC2를 켜고(Start) 끄기(Stop)만 하면 됩니다. 켜면 저절로 준비하고, 준비가 끝나야 일을 받습니다. 끌 때 먼저 할 일은 없습니다
- **정한 시간에 켜고 끄기:** EventBridge → Scheduler → **Create schedule**을 두 개 만듭니다. 시간대 `Asia/Seoul`, cron `0 10 * * ? *`는 EC2 `StartInstances`, `0 18 * * ? *`는 `StopInstances`, 입력은 둘 다 `{"InstanceIds":["i-..."]}`, Flexible time window는 Off. 역할은 `scheduler.amazonaws.com`이 쓰고, 이 인스턴스의 `ec2:StartInstances`와 `ec2:StopInstances`만 있으면 됩니다
- **GPU가 끊기면:** GPU 서버가 1분마다 GPU가 잡히는지 보고, 안 잡히면 컨테이너를 스스로 새로 만듭니다. 그동안은 지금 서버가 만듭니다
- **새 버전:** GPU 서버가 1분마다 사이트의 커밋을 보고 스스로 같은 코드로 바꿉니다. 만드는 방법의 번호(`VERSION`)가 다른 동안에는 지금 서버가 만듭니다
- **여러 대로 늘리기:** 여러 명이 한꺼번에 만드는 날에만 더 켭니다
  1. Service Quotas → **Amazon EC2** → `Running On-Demand G and VT instances`를 `8 × 대수`로 늘려 달라고 신청합니다. 며칠 걸릴 수 있습니다
  2. 지금 GPU 서버에서 **Create image**로 AMI를 만들고, 그 AMI로 같은 종류, 보안 그룹, 역할, 홉 제한 `2`의 서버를 더 켭니다. `setup.sh`는 다시 하지 않습니다. 켜지면 스스로 사이트와 같은 코드로 맞춥니다
  3. `/purrfect-fit/DOG_GPU_URL`에 주소를 쉼표로 이어 적습니다. 예: `http://10.0.1.5:8200,http://10.0.2.7:8200`. 다시 배포합니다. 꺼 둔 서버의 주소가 들어 있어도 됩니다
  4. `https://사이트주소/api/dog-maker/health`의 `gpuServers`가 켠 대수와 같은지 봅니다. 사람들이 오기 전에 모두 켜 둡니다. 이미 줄에 선 강아지는 나중에 켠 GPU 서버로 옮겨 가지 않습니다(지금 서버에서 기다리던 것만 옮깁니다)
  5. 끝나면 끕니다. 꺼 둔 서버는 디스크 요금만 나옵니다. 더 안 쓸 서버는 Terminate 합니다
- **그만 쓰기:** `DOG_GPU_URL`을 지우고 다시 배포합니다
- **기록 보기:** GPU 서버에서 `sudo docker logs --tail 50 dog-gpu`, `sudo journalctl -u dog-gpu -n 50`. 지금 서버에서 `sudo docker logs purrfect-fit-server-dog-maker-1 2>&1 | grep "GPU 서버"`

## 3D 옷 저절로 만들기 켜기

새 옷 상품이 DB에 들어오면 백엔드가 AI로 상세 사진을 읽고, 옷 만드는 서버(`dog-clothes`)가 3D 옷을 만듭니다.
옷 만드는 서버는 배포하면 켜지지만, 아래 값을 넣기 전에는 아무것도 만들지 않고 AI 비용도 들지 않습니다.

1. S3 → `purrfect-fit-images-2233` → **Permissions** → **Cross-origin resource sharing (CORS)** → **Edit**에 아래를 넣습니다. 없으면 옷을 입힐 때 실패합니다. 이미 적힌 규칙이 있으면 지우지 말고 `[ ]` 안에 더합니다.

```json
[
  {
    "AllowedHeaders": [],
    "AllowedMethods": ["GET"],
    "AllowedOrigins": ["https://사이트주소"],
    "ExposeHeaders": []
  }
]
```

2. Parameter Store에 아래 값을 **한꺼번에** 넣습니다. AI 값 없이 `DOG_CLOTHES_URL`만 넣으면 그때 있던 옷 상품은 실패로 남고, 저절로 다시 만들지 않습니다.

| 이름 | 종류 | 값 |
| --- | --- | --- |
| `/purrfect-fit/LLM_PROVIDER` | String | `google`, `openai`, `bedrock` 중 하나. `bedrock`은 아래 "채팅과 후기 AI를 Bedrock으로 바꾸기"를 먼저 합니다 |
| `/purrfect-fit/LLM_MODEL` | String | 쓸 모델 이름 |
| `/purrfect-fit/PHOTO_LLM_PROVIDER` | String | (선택) 사진 읽기와 상담의 위험 찾기만 다른 AI를 쓸 때. 예: `google` |
| `/purrfect-fit/PHOTO_LLM_MODEL` | String | (선택) 위와 함께 넣습니다. 예: `gemini-3.5-flash-lite` |
| `/purrfect-fit/GEMINI_API_KEY`, `OPENAI_API_KEY` | SecureString | 위에 적은 회사의 API 키. 두 회사를 쓰면 둘 다 |
| `/purrfect-fit/DOG_CLOTHES_URL` | String | `http://dog-clothes:8101` |

3. Actions → `deploy` → **Run workflow**(dev)를 누릅니다. 이미 있던 옷 상품(시드 10개)도 하나씩 읽으므로 상품마다 AI를 3~4번, 많으면 10번 넘게 부릅니다.
4. `https://사이트주소/api/products/상품번호/clothes`의 `status`가 `ready`이면 다 된 것입니다. `failed`이면 이유가 `product_models` 표의 `failure_reason`에 있습니다(`tools/dog-clothes/README.md`).

끄려면 `/purrfect-fit/DOG_CLOTHES_URL`을 지우고 다시 배포합니다. 만들어 둔 옷은 그대로 입혀집니다.

## 채팅과 후기 AI를 Bedrock으로 바꾸기

서버는 API 키 대신 EC2 역할로 Bedrock의 Claude Haiku 5.5를 부릅니다. 로컬은 각자 `backend/.env`의 키를 그대로 씁니다. 서울에서는 글로벌 방식만 되어, 대화가 해외 리전에서 처리될 수 있습니다.

1. 관리자 계정으로 콘솔 리전을 **서울**로 맞추고 Bedrock → **Model catalog** → **Claude Haiku 5.5**를 플레이그라운드에서 열어 질문을 한 번 보냅니다. 첫 호출 때 사용 신청이 됩니다(최대 2분). 계정에 결제 수단이 있어야 합니다.
2. IAM → **Roles** → `purrfect-fit-server` → **Add permissions** → **Create inline policy** → **JSON**에 아래를 넣습니다. `계정번호` 세 곳을 바꿉니다.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
      "Resource": "arn:aws:bedrock:ap-northeast-2:계정번호:inference-profile/global.anthropic.claude-haiku-5-5",
      "Condition": { "StringEquals": { "aws:RequestedRegion": "ap-northeast-2" } }
    },
    {
      "Effect": "Allow",
      "Action": ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
      "Resource": "arn:aws:bedrock:ap-northeast-2::foundation-model/anthropic.claude-haiku-5-5",
      "Condition": {
        "StringEquals": {
          "aws:RequestedRegion": "ap-northeast-2",
          "bedrock:InferenceProfileArn": "arn:aws:bedrock:ap-northeast-2:계정번호:inference-profile/global.anthropic.claude-haiku-5-5"
        }
      }
    },
    {
      "Effect": "Allow",
      "Action": ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
      "Resource": "arn:aws:bedrock:::foundation-model/anthropic.claude-haiku-5-5",
      "Condition": {
        "StringEquals": {
          "aws:RequestedRegion": "unspecified",
          "bedrock:InferenceProfileArn": "arn:aws:bedrock:ap-northeast-2:계정번호:inference-profile/global.anthropic.claude-haiku-5-5"
        }
      }
    }
  ]
}
```

3. **Bedrock을 지원하는 코드가 배포된 뒤** Parameter Store를 아래처럼 바꿉니다. 먼저 바꾸면 옛 코드가 `bedrock`을 몰라 백엔드가 켜지지 않습니다. `GEMINI_API_KEY`는 사진 읽기에 쓰므로 지우지 않습니다.

| 이름 | 값 |
| --- | --- |
| `/purrfect-fit/LLM_PROVIDER` | `bedrock` |
| `/purrfect-fit/LLM_MODEL` | `global.anthropic.claude-haiku-5-5` |
| `/purrfect-fit/PHOTO_LLM_PROVIDER` | `google` |
| `/purrfect-fit/PHOTO_LLM_MODEL` | `gemini-3.5-flash-lite` |

4. Actions → `deploy` → **Run workflow**(dev)를 누르고, 펫 에이전트에 말을 걸어 확인합니다. 되돌리려면 `LLM_PROVIDER`와 `LLM_MODEL`을 이전 값으로 바꾸고 다시 배포합니다.

## 원료 저절로 읽기 켜기

새 사료·간식·영양제가 DB에 들어오면 백엔드가 원료를 저장합니다. 원료 글자(`raw_ingredients`)가 있으면 AI 없이 나누고, 없으면 AI가 상품 사진을 두 번 읽습니다.
두 번이 같을 때만 저장합니다. 다르거나, 잘렸거나, 상품 이름에 있는 원료가 빠졌으면 저장하지 않고 확인할 목록에 남깁니다.

Parameter Store에 위 표의 AI 값과 아래 값을 넣고 다시 배포합니다. 값이 없으면 아무것도 읽지 않습니다.

| 이름 | 종류 | 값 |
| --- | --- | --- |
| `/purrfect-fit/READ_LABELS_PER_DAY` | String | 하루에 사진을 읽을 상품 수. 예: `100` |

상품 하나에 AI를 두 번 부르고, 답의 형식이 틀리면 한 번씩 더 부릅니다. 옷 사진 읽기와 한도를 나눠 쓰므로 하루 한도의 절반보다 적게 적습니다.
시연에 나올 상품은 저장된 원료를 눈으로 한 번 확인합니다. 두 번 다 똑같이 틀리면 알아낼 수 없습니다.

확인할 상품은 서버에서 봅니다.

```bash
sudo docker exec purrfect-fit-server-backend-1 python -m app.products.label_checks
```

끄려면 값을 지우고 다시 배포합니다. 저장한 원료는 그대로 남습니다.

## 옷의 사이즈표 저절로 읽기

사이즈(`product_sizes`)가 없는 옷이 DB에 있으면 백엔드가 상품 사진에서 사이즈표를 찾고, 그 자리만 키워 AI로 두 번 읽습니다. 두 번이 같을 때만 저장하고 옵션과 잇습니다. 저장한 옷은 3D 옷 만들기가 이어서 만듭니다.
옷을 잰 표라고 글로 적혀 있을 때만 사이즈 추천에 씁니다. 아니면 `size_measure_type`을 비워 두고, 추천은 "모름"으로 나옵니다.
다르거나, 숫자가 이상하거나, 옵션에 사이즈가 없으면 저장하지 않습니다. 이미 사이즈가 있는 상품과 옵션의 가격, 재고는 건드리지 않습니다.

Parameter Store에 위 표의 AI 값, `DOG_CLOTHES_URL`과 아래 값을 넣고 다시 배포합니다. 값이 없으면 아무것도 읽지 않습니다.

| 이름 | 종류 | 값 |
| --- | --- | --- |
| `/purrfect-fit/READ_SIZES_PER_DAY` | String | 하루에 읽을 옷의 수. 예: `100` |

옷 하나에 AI를 세 번 부르고, 답의 형식이 틀리면 한 번씩 더 부릅니다. 3D 옷 만들기, 원료 읽기와 한도를 나눠 씁니다.
시연에 나올 옷은 저장된 사이즈를 사진과 한 번 견줘 봅니다. 두 번 다 똑같이 틀리면 알아낼 수 없습니다.

```bash
# 저장한 옷과 확인할 옷 보기
sudo docker exec purrfect-fit-server-backend-1 python -m app.products.size_checks
# 잘못 저장한 옷의 사이즈 지우기
sudo docker exec purrfect-fit-server-backend-1 python -m app.products.size_checks --undo <상품 번호>
```

끄려면 값을 지우고 다시 배포합니다. 저장한 사이즈는 그대로 남습니다.

## 사이트 주소가 바뀌지 않게 하기와 바꾸기

지금 주소는 `https://3-34-166-163.sslip.io`입니다. `sslip.io`는 이름에 적힌 IP(`3.34.166.163`)로 연결해 주는 외부 서비스라서, **IP가 바뀌면 사이트 주소도 바뀝니다.**

### 주소가 유지되는 조건

EC2 → **Elastic IPs**에 `3.34.166.163`이 있고, **Associated instance ID**가 EC2 `purrfect-fit`이어야 합니다.

| 하는 일 | 주소 |
| --- | --- |
| EC2를 재부팅하거나 껐다 켜기, 사양 바꾸기 | 그대로 |
| EC2를 지우고(Terminate) 새로 만들기 | 고정 IP는 계정에 남습니다. 새 서버에 연결하면 그대로 |
| 고정 IP 연결만 끊기(Disassociate) | 사이트가 끊깁니다. 다시 연결하면 그대로 |
| 고정 IP를 반납하기(**Release**) | 주소를 잃습니다. 다른 사람이 그 IP를 받을 수 있으니 **누르지 않습니다** |

`sslip.io`에 장애가 나면 서버가 멀쩡해도 사이트가 열리지 않을 수 있습니다.

### 서버를 새로 만들었을 때 (주소는 그대로)

옛 서버를 지우기 전에 위 "만든 3D 강아지를 S3에 두기"의 "모두 옮겨졌습니다"를 확인합니다.

1. "0. 먼저 있어야 하는 것"대로 새 서버를 준비합니다. 보안 그룹은 옛 서버와 같은 것을 씁니다. DB와 GPU 서버가 그 보안 그룹을 보고 접속을 받습니다
2. EC2 → **Elastic IPs** → `3.34.166.163` 선택 → **Actions** → **Associate Elastic IP address** → 새 서버를 고릅니다. 옛 서버에 연결돼 있으면 **Allow this Elastic IP address to be reassociated**도 체크합니다. 이때부터 배포가 끝날 때까지 사이트가 끊깁니다
3. 새 서버의 `인스턴스ID`로 GitHub 변수 `EC2_INSTANCE_ID`와 역할 `purrfect-fit-deploy`의 인라인 정책을 고칩니다
4. Actions → `deploy` → **Run workflow**(dev)를 누릅니다. HTTPS 인증서는 저절로 새로 받습니다

### 고정 IP를 반납해 버렸을 때

1. 콘솔 위쪽의 CloudShell에서 되찾아 봅니다. 다른 계정이 이미 받아 갔으면 되찾을 수 없습니다

```bash
aws ec2 allocate-address --region ap-northeast-2 --domain vpc --address 3.34.166.163
```

2. 되찾았으면 **Elastic IPs**에서 EC2 `purrfect-fit`에 연결합니다. 주소는 그대로입니다
3. 못 찾았으면 **Allocate Elastic IP address**로 새로 받아 연결하고, 아래 순서로 주소를 바꿉니다. 새 주소는 IP의 점을 `-`로 바꾼 `새-IP.sslip.io`입니다. 예: `1.2.3.4` → `1-2-3-4.sslip.io`. 옛 주소에서 넘겨 줄 수 없으니 사용자에게 새 주소를 알립니다

### 주소를 바꾸는 순서

1. 새 주소가 고정 IP로 연결되는지 봅니다. `dig +short 새주소`에 고정 IP가 나와야 합니다. 도메인을 샀으면 A 레코드를 고정 IP로 둡니다
2. S3 → `purrfect-fit-images-2233` → **Permissions** → **CORS**의 `AllowedOrigins`에 `https://새주소`를 **더합니다**. 빠지면 3D 옷 입히기가 실패합니다
3. [카카오 개발자 사이트](https://developers.kakao.com) → 앱 → **플랫폼 키** → JavaScript 키의 **JavaScript SDK 도메인**에 `https://새주소`를 더합니다. 빠지면 지도가 나오지 않습니다
4. 옛 주소도 아직 이 서버로 연결되면, `Caddyfile` 맨 아래에 이것을 더한 PR을 올려 승인까지 받아 둡니다. **아직 머지하지 않습니다.** 없으면 옛 주소는 바로 끊깁니다

```
옛주소 {
	redir https://{$DOMAIN}{uri} 308
}
```

5. Parameter Store의 `/purrfect-fit/DOMAIN`을 `새주소`로 바꿉니다. `https://`는 뺍니다. HTTPS 인증서와 로그인을 허용하는 주소가 이 값을 따라 바뀝니다
6. 4번의 PR을 머지하고, Actions → `deploy` → **Run workflow**(dev)를 누릅니다. 5번보다 먼저 머지하면 같은 주소가 두 번 적혀 배포가 실패합니다
7. GPU 서버를 쓰면 켜서 아래를 실행합니다. 안 하면 새 버전이 배포돼도 옛 코드에 머뭅니다

```bash
sudo /opt/dog-gpu/repo/tools/dog-model/gpu/setup.sh 새주소
```

8. 아래 "주소를 바꾼 뒤 확인하기"를 마치면 S3와 카카오에서 옛 주소를 지웁니다

배포가 실패하면 이전 버전이 옛 주소로 다시 켜집니다. 바로 고칠 수 없으면 `DOMAIN`도 옛 주소로 돌려놓고, 머지한 4번의 PR도 되돌립니다. `DOMAIN`만 돌려놓으면 다음 배포도 실패합니다.

사용자는 모두 다시 로그인해야 합니다. 장바구니와 찜한 상품은 회원 것도 브라우저에만 저장돼 있어 새 주소로 옮겨지지 않습니다. 주문 내역은 DB에 있어 그대로입니다. 바꾸기 전에 미리 알립니다.

### 주소를 바꾼 뒤 확인하기

| 확인할 것 | 방법 |
| --- | --- |
| HTTPS | `https://새주소`가 경고 없이 열립니다 |
| 로그인 | 로그인하고 새로고침해도 유지됩니다. "허용되지 않은 요청 출처입니다."가 나오면 `DOMAIN` 값을 봅니다. 소셜 로그인은 없어서 콜백 주소는 바꿀 것이 없습니다 |
| 3D 옷 | 내 옷장의 "입혀보기"에서 옷이 입혀집니다 |
| 지도 | 내 주변에서 지도가 보입니다 |
| 옛 주소 | 4번을 했으면 새 주소로 넘어갑니다 |

## 서버에서 확인하기

EC2 → 연결 → Session Manager로 들어갑니다. 저장소가 공개라 GitHub에는 실패한 단계만 나오고, 자세한 내용은 서버에 있습니다.

```bash
sudo cat /opt/purrfect-fit/deploy.log
sudo docker logs --tail 100 purrfect-fit-server-backend-1
```

상품은 배포할 때 자동으로 들어가지 않습니다. 필요하면 첫 배포 뒤 한 번만 실행합니다.

```bash
sudo docker exec purrfect-fit-server-backend-1 python -m app.products.seed
```

AI 건강 상담에 답할 가상 병원 2곳도 한 번만 넣습니다. 첫 줄을 실행한 뒤 수의사 계정의 비밀번호(8자 이상)를 치고 Enter를 누릅니다. 글자는 화면에 보이지 않습니다. 이 계정은 보호자의 상담을 볼 수 있으므로 비밀번호는 팀에서만 씁니다.

```bash
read -rs DEMO_VET_PASSWORD && export DEMO_VET_PASSWORD
sudo --preserve-env=DEMO_VET_PASSWORD docker exec -e DEMO_VET_PASSWORD purrfect-fit-server-backend-1 python -m app.consults.seed
```

AI 건강 상담에서 보여 줄 근거 자료를 넣고, 담당자가 원문과 비교한 번호만 검토 표시를 합니다. 검토 표시가 없으면 화면에 나오지 않습니다. 요약이 바뀌면 `load`가 검토 표시를 지우므로 다시 검토합니다.

```bash
sudo docker exec purrfect-fit-server-backend-1 python -m app.consults.sources load
sudo docker exec purrfect-fit-server-backend-1 python -m app.consults.sources review 검토한-사람의-이메일 1 2 5
```

## 알아둘 점

- 되돌리기는 코드만 됩니다. DB 표는 새 버전 상태로 남으므로, 칸을 지우거나 이름을 바꾸는 변경은 두 번에 나눠 배포합니다.
- 배포할 때 몇 초 동안 사이트가 끊깁니다.
- 3D 강아지 서버는 처음 켜진 뒤에 모델(약 2.6GB)을 받습니다. 그동안은 강아지를 만들지 못합니다.
- 서버 메모리는 16GB가 필요합니다. 3D 강아지 서버의 한도(`mem_limit`)는 6GB입니다.
