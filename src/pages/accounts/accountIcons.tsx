import React from 'react'
import { ApiOutlined, CloudOutlined, CloudServerOutlined, KeyOutlined, LockOutlined, SafetyCertificateOutlined, UserOutlined } from '@ant-design/icons'
import { DeploymentAccountType } from 'pages/apis/deploymentAccount'

// One icon per account family, shared by the Accounts list, create and detail pages.
export function accountTypeIcon(accountType: number): React.ReactNode {
  switch (accountType) {
    case DeploymentAccountType.AzureSubscription:
    case DeploymentAccountType.AzureServicePrincipal:
    case DeploymentAccountType.AzureOidc:
      return <CloudOutlined />
    case DeploymentAccountType.AmazonWebServicesAccount:
    case DeploymentAccountType.AmazonWebServicesRoleAccount:
    case DeploymentAccountType.AmazonWebServicesOidcAccount:
      return <CloudServerOutlined />
    case DeploymentAccountType.UsernamePassword:
      return <UserOutlined />
    case DeploymentAccountType.Token:
      return <KeyOutlined />
    case DeploymentAccountType.ClientCertificate:
      return <SafetyCertificateOutlined />
    case DeploymentAccountType.SshKeyPair:
      return <LockOutlined />
    default:
      return <ApiOutlined />
  }
}
