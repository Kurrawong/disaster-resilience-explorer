// The Disaster Resilience Explorer on Azure, in one resource group (see README.md in this folder):
//   - a storage account: container `data` (map files, anonymous read with CORS, for range requests)
//     and container `kg-store` (private: the KG's N-Quads, KG snapshots, the sqlib catalogue, the VM's files)
//   - one VM (Standard_L2as_v4 by default: 2 vCPU, 16 GB, local NVMe) running Fuseki, read-only
//     sqlib and Caddy, which restores or builds its KG at every start (vm/start.sh)
//   - the identity `dr-explorer-builder`, which build.bicep's build VM runs as: it writes both
//     containers, restarts the site VM and deletes the build VM when the build ends (README.md, Build)
// The app itself is on GitHub Pages (.github/workflows/pages.yml). deploy.sh runs this template, then
// uploads the files.

@description('Azure region of the storage account and the VM.')
param location string = resourceGroup().location

@description('Storage account name: 3 to 24 lower-case letters and digits, unique in Azure.')
@minLength(3)
@maxLength(24)
param storageName string = 'drexplorer${uniqueString(resourceGroup().id)}'

@description('VM size. Standard_L4as_v4 (32 GB) is the step up if 16 GB is not enough (decision runtime-vm-l2as-v4).')
param vmSize string = 'Standard_L2as_v4'

@description('DNS label of the VM\'s public IP: the API is https://<label>.<location>.cloudapp.azure.com.')
param dnsLabel string = 'dr-explorer-${uniqueString(resourceGroup().id)}'

@description('Host name for the API once DNS points it at the VM, such as dr-explorer-api.app.dev.kurrawong.ai. Empty: the VM\'s cloudapp.azure.com name. Caddy gets the certificate for whichever is used.')
param apiHostName string = ''

@description('Admin user on the VM.')
param adminUser string = 'azureuser'

@description('SSH public key of the admin user.')
param adminPublicKey string

@description('Address or CIDR range allowed to SSH to the VM, such as the deployer\'s public IP.')
param sshSource string

@description('Fuseki image; part of the KG snapshot key, so a change rebuilds the KG.')
param fusekiImage string = 'ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690'

@description('sqlib image. sha-e1045605e569 answered the same as the Monstera build on a copy of its catalogue, read-only.')
param sqlibImage string = 'ghcr.io/recalcitrantsupplant/sqlib:sha-e1045605e569'

param tags object = {
  project: 'spatial-kg-pattern'
  app: 'disaster-recovery-explorer'
}

// ---- Storage --------------------------------------------------------------------------------

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    accessTier: 'Hot'
    // Only the data container allows anonymous read; kg stays private.
    allowBlobPublicAccess: true
    allowSharedKeyAccess: true
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    cors: {
      corsRules: [
        {
          // Public ASGS data read by the app with range requests.
          allowedOrigins: [ '*' ]
          allowedMethods: [ 'GET', 'HEAD', 'OPTIONS' ]
          allowedHeaders: [ '*' ]
          exposedHeaders: [ 'Content-Range', 'Content-Length', 'Accept-Ranges', 'ETag', 'Last-Modified' ]
          maxAgeInSeconds: 3600
        }
      ]
    }
  }
}

resource dataContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'data'
  properties: { publicAccess: 'Blob' }
}

resource kgContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'kg-store'
  properties: { publicAccess: 'None' }
}

// ---- Network --------------------------------------------------------------------------------

resource nsg 'Microsoft.Network/networkSecurityGroups@2023-11-01' = {
  name: 'dr-explorer-nsg'
  location: location
  tags: tags
  properties: {
    securityRules: [
      {
        // 80 for the ACME HTTP challenge and the redirect to HTTPS.
        name: 'web'
        properties: {
          priority: 100
          direction: 'Inbound'
          access: 'Allow'
          protocol: 'Tcp'
          sourceAddressPrefix: 'Internet'
          sourcePortRange: '*'
          destinationAddressPrefix: '*'
          destinationPortRanges: [ '80', '443' ]
        }
      }
      {
        name: 'ssh'
        properties: {
          priority: 110
          direction: 'Inbound'
          access: 'Allow'
          protocol: 'Tcp'
          sourceAddressPrefix: sshSource
          sourcePortRange: '*'
          destinationAddressPrefix: '*'
          destinationPortRange: '22'
        }
      }
    ]
  }
}

resource vnet 'Microsoft.Network/virtualNetworks@2023-11-01' = {
  name: 'dr-explorer-vnet'
  location: location
  tags: tags
  properties: {
    addressSpace: { addressPrefixes: [ '10.40.0.0/24' ] }
    subnets: [
      {
        name: 'vm'
        properties: {
          addressPrefix: '10.40.0.0/26'
          networkSecurityGroup: { id: nsg.id }
        }
      }
    ]
  }
}

resource ip 'Microsoft.Network/publicIPAddresses@2023-11-01' = {
  name: 'dr-explorer-ip'
  location: location
  tags: tags
  sku: { name: 'Standard' }
  properties: {
    publicIPAllocationMethod: 'Static'
    dnsSettings: { domainNameLabel: dnsLabel }
  }
}

resource nic 'Microsoft.Network/networkInterfaces@2023-11-01' = {
  name: 'dr-explorer-nic'
  location: location
  tags: tags
  properties: {
    ipConfigurations: [
      {
        name: 'ipconfig1'
        properties: {
          subnet: { id: vnet.properties.subnets[0].id }
          privateIPAllocationMethod: 'Dynamic'
          publicIPAddress: { id: ip.id }
        }
      }
    ]
  }
}

// ---- VM -------------------------------------------------------------------------------------

// First boot only: install Docker and azcopy, and the unit that runs vm/start.sh at every boot.
var apiHost = empty(apiHostName) ? ip.properties.dnsSettings.fqdn : apiHostName

var bootstrap = replace(replace(replace(replace(loadTextContent('vm/bootstrap.sh'),
  '__ACCOUNT__', storage.name),
  '__SITE_ADDRESS__', apiHost),
  '__FUSEKI_IMAGE__', fusekiImage),
  '__SQLIB_IMAGE__', sqlibImage)

resource vm 'Microsoft.Compute/virtualMachines@2024-07-01' = {
  name: 'dr-explorer-vm'
  location: location
  tags: tags
  identity: { type: 'SystemAssigned' }
  properties: {
    hardwareProfile: { vmSize: vmSize }
    storageProfile: {
      // The L v4 sizes take NVMe disk controllers only.
      diskControllerType: 'NVMe'
      imageReference: {
        publisher: 'Canonical'
        offer: 'ubuntu-24_04-lts'
        sku: 'server'
        version: 'latest'
      }
      // A managed OS disk, so Docker images and Caddy's certificate survive a deallocation.
      osDisk: {
        createOption: 'FromImage'
        diskSizeGB: 64
        managedDisk: { storageAccountType: 'StandardSSD_LRS' }
        deleteOption: 'Delete'
      }
    }
    osProfile: {
      computerName: 'dr-explorer'
      adminUsername: adminUser
      customData: base64(bootstrap)
      linuxConfiguration: {
        disablePasswordAuthentication: true
        ssh: { publicKeys: [ { path: '/home/${adminUser}/.ssh/authorized_keys', keyData: adminPublicKey } ] }
      }
    }
    networkProfile: { networkInterfaces: [ { id: nic.id, properties: { deleteOption: 'Delete' } } ] }
  }
}

// The VM reads its files and the KG inputs from kg-store, and writes KG snapshots there.
var blobDataContributor = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')

resource vmOnKg 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: kgContainer
  name: guid(kgContainer.id, vm.id, blobDataContributor)
  properties: {
    roleDefinitionId: blobDataContributor
    principalId: vm.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

output storageAccount string = storage.name
output dataBase string = '${storage.properties.primaryEndpoints.blob}data/'
output apiBase string = 'https://${apiHost}'
output vmFqdn string = ip.properties.dnsSettings.fqdn
output vmName string = vm.name
output sshTarget string = '${adminUser}@${ip.properties.dnsSettings.fqdn}'

// ---- Builder --------------------------------------------------------------------------------

// The build VM (build.bicep) runs as this identity. It writes the KG inputs, snapshots, build cache
// and map files to the storage account, restarts the site VM to restore the new snapshot, and
// deletes itself when the build ends, which needs Contributor on this resource group.
resource builder 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'dr-explorer-builder'
  location: location
  tags: tags
}

resource builderOnStorage 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: storage
  name: guid(storage.id, builder.id, blobDataContributor)
  properties: {
    roleDefinitionId: blobDataContributor
    principalId: builder.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

var contributor = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b24988ac-6180-42a0-ab88-20f7382dd24c')

resource builderOnGroup 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(resourceGroup().id, builder.id, contributor)
  properties: {
    roleDefinitionId: contributor
    principalId: builder.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

output builderId string = builder.id
output builderClientId string = builder.properties.clientId
output subnetId string = vnet.properties.subnets[0].id
output siteAddress string = apiHost
output fusekiImage string = fusekiImage
output sqlibImage string = sqlibImage
