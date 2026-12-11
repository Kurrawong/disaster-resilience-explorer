// One build VM of the Disaster Resilience Explorer (README.md in this folder, Build). It runs as the identity
// dr-explorer-builder from main.bicep, builds commit `commit` with build/pipeline.sh, and deletes
// itself, with its disk, network interface and public IP, when the build ends.

@description('Azure region; the same as main.bicep\'s.')
param location string = resourceGroup().location

@description('The run\'s name: the VM is dr-build-<run>, and its stats go to kg-store/build-runs/<run>/.')
param run string

@description('The git commit to build.')
param commit string

@description('The repository to clone.')
param repo string = 'https://github.com/Kurrawong/disaster-resilience-explorer.git'

@description('VM size: 8 vCPU, 64 GB and 440 GB of local NVMe.')
param vmSize string = 'Standard_E8ads_v7'

@description('Only these pipeline stages, space-separated, and no publish. Empty: every stage, then publish.')
param stages string = ''

@description('Stages to build again although their cache key is unchanged, for new source data.')
param refresh string = ''

@description('Keep the VM after the build: 1 keeps it.')
param keep string = '0'

param storageAccount string
param builderId string
param builderClientId string
param subnetId string
param siteAddress string
param fusekiImage string
param sqlibImage string
param adminUser string = 'azureuser'
param adminPublicKey string

param tags object = {
  project: 'spatial-kg-pattern'
  app: 'disaster-recovery-explorer'
  role: 'build'
}

var name = 'dr-build-${run}'

var script = reduce([
    { k: '__ACCOUNT__', v: storageAccount }
    { k: '__RUN__', v: run }
    { k: '__COMMIT__', v: commit }
    { k: '__REPO__', v: repo }
    { k: '__CLIENT_ID__', v: builderClientId }
    { k: '__SITE_VM__', v: 'dr-explorer-vm' }
    { k: '__SITE_ADDRESS__', v: siteAddress }
    { k: '__FUSEKI_IMAGE__', v: fusekiImage }
    { k: '__SQLIB_IMAGE__', v: sqlibImage }
    { k: '__STAGES__', v: '"${stages}"' }
    { k: '__REFRESH__', v: '"${refresh}"' }
    { k: '__KEEP__', v: keep }
  ], loadTextContent('build/vm-build.sh'), (text, p) => replace(text, p.k, p.v))

resource ip 'Microsoft.Network/publicIPAddresses@2023-11-01' = {
  name: '${name}-ip'
  location: location
  tags: tags
  sku: { name: 'Standard' }
  properties: { publicIPAllocationMethod: 'Static' }
}

resource nic 'Microsoft.Network/networkInterfaces@2023-11-01' = {
  name: '${name}-nic'
  location: location
  tags: tags
  properties: {
    ipConfigurations: [
      {
        name: 'ipconfig1'
        properties: {
          subnet: { id: subnetId }
          privateIPAllocationMethod: 'Dynamic'
          publicIPAddress: { id: ip.id, properties: { deleteOption: 'Delete' } }
        }
      }
    ]
  }
}

resource vm 'Microsoft.Compute/virtualMachines@2024-07-01' = {
  name: name
  location: location
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${builderId}': {} } }
  properties: {
    hardwareProfile: { vmSize: vmSize }
    storageProfile: {
      diskControllerType: 'NVMe'
      imageReference: { publisher: 'Canonical', offer: 'ubuntu-24_04-lts', sku: 'server', version: 'latest' }
      osDisk: {
        createOption: 'FromImage'
        diskSizeGB: 64
        managedDisk: { storageAccountType: 'StandardSSD_LRS' }
        deleteOption: 'Delete'
      }
    }
    osProfile: {
      computerName: 'dr-build'
      adminUsername: adminUser
      customData: base64(script)
      linuxConfiguration: {
        disablePasswordAuthentication: true
        ssh: { publicKeys: [ { path: '/home/${adminUser}/.ssh/authorized_keys', keyData: adminPublicKey } ] }
      }
    }
    networkProfile: { networkInterfaces: [ { id: nic.id, properties: { deleteOption: 'Delete' } } ] }
  }
}

output vmName string = vm.name
