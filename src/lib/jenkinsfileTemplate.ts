const SAFE_NAME_PATTERN = /^[A-Za-z0-9_.-]+$/;

export function isValidJobName(jobName: string) {
  return SAFE_NAME_PATTERN.test(jobName);
}

export function generatePortalJenkinsfile({
  jenkinsJobName,
  portalBaseUrl,
  gitCredentialsId = "github-pat",
  devBranch = "develop",
  preprodBranch = "preprod",
  uatBranch = "uat",
  prodBranch = "main",
}: {
  jenkinsJobName: string;
  portalBaseUrl: string;
  gitCredentialsId?: string;
  devBranch?: string;
  preprodBranch?: string;
  uatBranch?: string;
  prodBranch?: string;
}) {
  if (!isValidJobName(jenkinsJobName)) {
    throw new Error("Invalid Jenkins job name");
  }

  const sanitizedCredId = gitCredentialsId
    .trim()
    .replace(/[^A-Za-z0-9_.-]/g, "") || "github-pat";
  const sanitizedBaseUrl = portalBaseUrl
    .trim()
    .replace(/\/+$/, "")
    .replace(/['\\\n\r]/g, "");
  const portalWebhookUrl = `${sanitizedBaseUrl}/api/jenkins/webhook`;
  const portalContextUrl = `${sanitizedBaseUrl}/api/jenkins/request-context`;

  return `pipeline {
    agent any

    parameters {
        string(
            name: 'APPROVAL_REQUEST_ID',
            defaultValue: '',
            description: 'Set by the DevOps Approval Portal when a change request is submitted.'
        )
    }

    environment {
        WEBHOOK_SECRET = credentials('JENKINS_WEBHOOK_SECRET')
        PORTAL_JOB_NAME = '${jenkinsJobName}'
    }

    stages {

        stage('Determine Gate') {
            steps {
                script {
                    env.SOURCE_BRANCH = env.BRANCH_NAME ?: env.GIT_BRANCH?.replaceFirst(/^origin\\//, '')
                    env.PARENT_REQUEST_ID = ''

                    def lastCommitMessage = sh(
                        script: 'git log -1 --pretty=%B',
                        returnStdout: true
                    ).trim()
                    def parentMatch = lastCommitMessage =~ /change-request:([a-f0-9]{24})/
                    if (parentMatch.find()) {
                        env.PARENT_REQUEST_ID = parentMatch.group(1)
                    }
                    env.ACTIVE_REQUEST_ID = params.APPROVAL_REQUEST_ID?.trim() ?: env.PARENT_REQUEST_ID
                    env.FUNCTIONAL_ONLY = (env.SOURCE_BRANCH == '${uatBranch}' && env.PARENT_REQUEST_ID) ? 'true' : 'false'
                    echo "APPROVAL_REQUEST_ID supplied: \${params.APPROVAL_REQUEST_ID?.trim() ? 'yes' : 'no'}"

                    if (env.SOURCE_BRANCH?.startsWith('feature/')) {
                        env.GATE_STAGE = 'FEATURE_TO_DEV'
                        env.TARGET_BRANCH = '${devBranch}'
                    } else if (env.SOURCE_BRANCH == '${devBranch}') {
                        env.GATE_STAGE = 'DEV_TO_PREPROD'
                        env.TARGET_BRANCH = '${preprodBranch}'
                    } else if (env.SOURCE_BRANCH == '${preprodBranch}') {
                        env.GATE_STAGE = 'PREPROD_TO_UAT'
                        env.TARGET_BRANCH = '${uatBranch}'
                    } else if (env.SOURCE_BRANCH == '${uatBranch}') {
                        env.GATE_STAGE = 'UAT_TO_PROD'
                        env.TARGET_BRANCH = '${prodBranch}'
                    } else {
                        env.GATE_STAGE = 'NONE'
                    }

                    // Only feature/* branches initiate new CHANGE_AVAILABLE drafts;
                    // develop/preprod/uat only notify the portal when continuing or starting an approval chain.
                    env.SHOULD_NOTIFY = (
                        env.GATE_STAGE != 'NONE' && (
                            params.APPROVAL_REQUEST_ID?.trim() ||
                            env.PARENT_REQUEST_ID?.trim() ||
                            env.GATE_STAGE == 'FEATURE_TO_DEV'
                        )
                    ) ? 'true' : 'false'

                    echo "Branch: \${env.SOURCE_BRANCH} -> Gate: \${env.GATE_STAGE} -> Target: \${env.TARGET_BRANCH} (notify: \${env.SHOULD_NOTIFY})"
                }
            }
        }

        stage('Notify Portal') {
            when { expression { env.SHOULD_NOTIFY == 'true' } }
            steps {
                script {
                    def eventType = params.APPROVAL_REQUEST_ID?.trim()
                        ? 'APPROVAL_STARTED'
                        : (env.FUNCTIONAL_ONLY == 'true' ? 'FUNCTIONAL_APPROVALS_STARTED' : (env.PARENT_REQUEST_ID ? 'CHAIN_CONTINUATION' : 'CHANGE_AVAILABLE'))
                    echo "Portal event: \${eventType}"
                    def payloadMap = [
                        eventType: eventType,
                        jenkinsJobName: env.PORTAL_JOB_NAME,
                        jenkinsFullJobName: env.JOB_NAME,
                        jenkinsBuildNumber: env.BUILD_NUMBER,
                        stage: env.GATE_STAGE,
                        sourceBranch: env.SOURCE_BRANCH,
                        targetBranch: env.TARGET_BRANCH,
                        commits: []
                    ]

                    if (eventType == 'APPROVAL_STARTED') {
                        payloadMap.approvalRequestId = params.APPROVAL_REQUEST_ID.trim()
                        payloadMap.jenkinsInputId = "approval-\${env.BUILD_NUMBER}"
                    } else if (eventType == 'CHAIN_CONTINUATION') {
                        payloadMap.parentRequestId = env.PARENT_REQUEST_ID
                        payloadMap.jenkinsInputId = "approval-\${env.BUILD_NUMBER}"
                    } else if (eventType == 'FUNCTIONAL_APPROVALS_STARTED') {
                        payloadMap.parentRequestId = env.PARENT_REQUEST_ID
                    } else {
                        payloadMap.chainId = "\${env.PORTAL_JOB_NAME}-\${env.SOURCE_BRANCH}-\${env.BUILD_NUMBER}"
                        payloadMap.authorEmail = sh(
                            script: 'git log -1 --format=%ae',
                            returnStdout: true
                        ).trim()
                    }

                    def payload = groovy.json.JsonOutput.toJson(payloadMap)

                    def portalResponse = httpRequest(
                        url: '${portalWebhookUrl}',
                        httpMode: 'POST',
                        contentType: 'APPLICATION_JSON',
                        requestBody: payload,
                        customHeaders: [[name: 'x-webhook-secret', value: env.WEBHOOK_SECRET]],
                        validResponseCodes: '100:599',
                        consoleLogResponseBody: true
                    )
                    if (portalResponse.status >= 400) {
                        error "Portal rejected \${eventType}: HTTP \${portalResponse.status}"
                    }
                }
            }
        }

        stage('Approval') {
            when {
                expression {
                    env.GATE_STAGE != 'NONE' && env.ACTIVE_REQUEST_ID?.trim() && (env.FUNCTIONAL_ONLY != 'true' || params.APPROVAL_REQUEST_ID?.trim())
                }
            }
            steps {
                script {
                    input id: "approval-\${env.BUILD_NUMBER}",
                          message: "Approve \${env.SOURCE_BRANCH} -> \${env.TARGET_BRANCH}?",
                          submitter: 'jenkins-service-account'
                }
            }
        }

        stage('Merge to target branch') {
            when {
                expression {
                    env.GATE_STAGE != 'NONE' && env.ACTIVE_REQUEST_ID?.trim() && (env.FUNCTIONAL_ONLY != 'true' || params.APPROVAL_REQUEST_ID?.trim())
                }
            }
            steps {
                script {
                    def authorName = 'jenkins-service-account'
                    def authorEmail = 'jenkins-bot@nexucon.com'
                    def submittedBy = ''

                    try {
                        def ctxResp = httpRequest(
                            url: "${portalContextUrl}?requestId=\${env.ACTIVE_REQUEST_ID}&format=text",
                            httpMode: 'GET',
                            customHeaders: [[name: 'x-webhook-secret', value: env.WEBHOOK_SECRET]],
                            validResponseCodes: '100:599'
                        )
                        if (ctxResp.status == 200 && ctxResp.content) {
                            def lines = ctxResp.content.split('\\r?\\n')
                            for (int i = 0; i < lines.length; i++) {
                                def line = lines[i]
                                if (line.startsWith('approvedByName=')) {
                                    def val = line.substring('approvedByName='.length()).replaceAll(/[\\r\\n"\\\`\$<>]/, '').trim()
                                    if (val) authorName = val
                                } else if (line.startsWith('approvedByEmail=')) {
                                    def val = line.substring('approvedByEmail='.length()).replaceAll(/[\\r\\n"\\\`\$<>]/, '').trim()
                                    if (val) authorEmail = val
                                } else if (line.startsWith('submittedBy=')) {
                                    submittedBy = line.substring('submittedBy='.length()).replaceAll(/[\\r\\n"\\\`\$<>]/, '').trim()
                                }
                            }
                        }
                    } catch (Exception err) {
                        echo "Unable to fetch approver context, falling back to Jenkins bot: \${err.message}"
                    }

                    def commitDetails = "Approved merge: \${env.SOURCE_BRANCH} -> \${env.TARGET_BRANCH} [change-request:\${env.ACTIVE_REQUEST_ID}]\\n\\nApproved-by: \${authorName} <\${authorEmail}>"
                    if (submittedBy) {
                        commitDetails += "\\nSubmitted-by: \${submittedBy}"
                    }

                    withCredentials([usernamePassword(credentialsId: '${sanitizedCredId}', usernameVariable: 'GIT_CRED_USER', passwordVariable: 'GIT_CRED_TOKEN')]) {
                        withEnv([
                            "GIT_AUTHOR_NAME=\${authorName}",
                            "GIT_AUTHOR_EMAIL=\${authorEmail}",
                            "MERGE_COMMIT_MSG=\${commitDetails}"
                        ]) {
                            sh '''
                                set +x
                                ASKPASS_SCRIPT=$(mktemp)
                                trap 'rm -f "$ASKPASS_SCRIPT"' EXIT
                                cat << 'EOF' > "$ASKPASS_SCRIPT"
#!/bin/sh
case "$1" in
  *Username*) printf '%s\\n' "$GIT_CRED_USER" ;;
  *Password*) printf '%s\\n' "$GIT_CRED_TOKEN" ;;
esac
EOF
                                chmod +x "$ASKPASS_SCRIPT"
                                export GIT_ASKPASS="$ASKPASS_SCRIPT"
                                export GIT_TERMINAL_PROMPT=0
                                git config user.email "jenkins-bot@nexucon.com"
                                git config user.name "jenkins-service-account"
                                git fetch origin "+refs/heads/*:refs/remotes/origin/*"
                                git checkout -B "$TARGET_BRANCH" "origin/$TARGET_BRANCH"
                                git pull origin "$TARGET_BRANCH"
                                git merge --no-ff "origin/$SOURCE_BRANCH" -m "$MERGE_COMMIT_MSG"
                                git push origin "$TARGET_BRANCH"
                            '''
                        }
                    }
                }
            }
        }
    }
}
`;
}
